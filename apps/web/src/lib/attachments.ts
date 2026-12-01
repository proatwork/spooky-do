/**
 * Files on tasks and comments (feature 008 contracts/http-api.md "Files"). Uploads send the raw
 * file with its name in the query (research R2), over XHR so each file shows its own progress.
 */
import { attachmentContentPath } from "@ppm/shared";
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { ApiError, api, toApiError, unwrap } from "./api";

type FilesEndpoint = (typeof api.api.workspaces)[":id"]["tasks"][":ref"]["attachments"];
export type TaskFiles = InferResponseType<FilesEndpoint["$get"], 200>;
export type Attachment = TaskFiles["files"][number];

/** Under the task's own key, so every live message about the task refreshes it too. */
export const attachmentKeys = {
  task: (workspaceId: string, ref: string) =>
    ["task", workspaceId, ref.toUpperCase(), "attachments"] as const,
};

export const taskFilesQuery = (workspaceId: string, ref: string) =>
  queryOptions({
    queryKey: attachmentKeys.task(workspaceId, ref),
    queryFn: () =>
      unwrap<TaskFiles>(
        api.api.workspaces[":id"].tasks[":ref"].attachments.$get({
          param: { id: workspaceId, ref },
        }),
      ),
  });

export const contentUrl = attachmentContentPath;

export interface UploadOptions {
  commentId?: string;
  /** A comment-box upload before the comment exists: the posted comment claims it (research R5). */
  draft?: boolean;
  /**
   * Straight to the connected bucket with a permit, then checked (research R3); otherwise
   * through the app to built-in storage. The task's file list says which (`direct`).
   */
  direct?: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** One XHR, for upload progress; resolves with the status and text of any answer. */
function send(
  method: string,
  url: string,
  body: File,
  headers: Record<string, string>,
  opts: { credentials: boolean; onProgress?: (fraction: number) => void; signal?: AbortSignal },
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    // Stopped before this step started (the box closed while the permit was asked for).
    if (opts.signal?.aborted) {
      reject(new DOMException("Upload stopped", "AbortError"));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.withCredentials = opts.credentials;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new ApiError(0, "UNKNOWN", ""));
    xhr.ontimeout = () => reject(new ApiError(0, "UNKNOWN", ""));
    xhr.onabort = () => reject(new DOMException("Upload stopped", "AbortError"));
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/** The attachment in an API answer, or the ApiError it carries. */
async function answered(answer: { status: number; text: string }): Promise<Attachment> {
  try {
    if (answer.status >= 200 && answer.status < 300) {
      const attachment = (JSON.parse(answer.text) as { attachment?: Attachment }).attachment;
      if (attachment?.id) return attachment;
      throw new Error("No attachment in the answer.");
    }
  } catch {
    // An answer the API didn't write (a proxy's page, an empty 204): an error, never an endless
    // "Uploading…".
    throw new ApiError(answer.status, "UNKNOWN", "");
  }
  let error: ApiError;
  try {
    error = await toApiError(
      new Response(answer.text, {
        status: answer.status,
        headers: { "content-type": "application/json" },
      }),
    );
  } catch {
    error = new ApiError(answer.status, "UNKNOWN", "");
  }
  throw error;
}

/** Uploads one file; resolves to the new attachment or rejects with ApiError. */
export async function uploadFile(
  workspaceId: string,
  ref: string,
  file: File,
  opts: UploadOptions = {},
): Promise<Attachment> {
  const task = `/api/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(ref)}`;
  if (opts.direct) {
    const permit = await unwrap<{
      attachment: Attachment;
      uploadUrl: string;
      headers: Record<string, string>;
    }>(
      api.api.workspaces[":id"].tasks[":ref"].attachments.uploads.$post({
        param: { id: workspaceId, ref },
        json: {
          name: file.name,
          size: file.size,
          ...(file.type ? { type: file.type } : {}),
          ...(opts.commentId ? { commentId: opts.commentId } : {}),
        },
      }),
    );
    // The bucket's own answer: anything but success is a failed upload.
    const put = await send("PUT", permit.uploadUrl, file, permit.headers, {
      credentials: false,
      ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (put.status < 200 || put.status >= 300) throw new ApiError(put.status, "UNKNOWN", "");
    // Closed while the file went up: nothing is attached (spec Edge Cases).
    if (opts.signal?.aborted) throw new DOMException("Upload stopped", "AbortError");
    const done = await unwrap<{ attachment?: Attachment }>(
      api.api.workspaces[":id"].attachments[":attachmentId"].complete.$post({
        param: { id: workspaceId, attachmentId: permit.attachment.id },
        query: opts.draft ? { draft: "true" } : {},
      }),
    );
    if (!done.attachment?.id) throw new ApiError(200, "UNKNOWN", "");
    return done.attachment;
  }
  const query = new URLSearchParams({ name: file.name });
  if (file.type) query.set("type", file.type);
  if (opts.commentId) query.set("commentId", opts.commentId);
  if (opts.draft) query.set("draft", "true");
  return answered(
    await send(
      "POST",
      `${task}/attachments?${query}`,
      file,
      {
        "content-type": "application/octet-stream",
      },
      {
        credentials: true,
        ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
        ...(opts.signal ? { signal: opts.signal } : {}),
      },
    ),
  );
}

/** Attaches a Dropbox link (feature 008 User Story 9, research R13). */
export function addDropboxLink(
  workspaceId: string,
  ref: string,
  link: { url: string; name?: string; commentId?: string },
) {
  return unwrap<{ attachment: Attachment }>(
    api.api.workspaces[":id"].tasks[":ref"].attachments.links.$post({
      param: { id: workspaceId, ref },
      json: link,
    }),
  );
}

export function removeFile(workspaceId: string, attachmentId: string) {
  return unwrap<void>(
    api.api.workspaces[":id"].attachments[":attachmentId"].$delete({
      param: { id: workspaceId, attachmentId },
    }),
  );
}
