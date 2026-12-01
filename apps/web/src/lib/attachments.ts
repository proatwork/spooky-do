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
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Uploads one file to built-in storage; resolves to the new attachment or rejects with ApiError. */
export function uploadFile(
  workspaceId: string,
  ref: string,
  file: File,
  opts: UploadOptions = {},
): Promise<Attachment> {
  const query = new URLSearchParams({ name: file.name });
  if (file.type) query.set("type", file.type);
  if (opts.commentId) query.set("commentId", opts.commentId);
  const url = `/api/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(ref)}/attachments?${query}`;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = async () => {
      try {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve((JSON.parse(xhr.responseText) as { attachment: Attachment }).attachment);
        } else {
          const res = new Response(xhr.responseText, {
            status: xhr.status,
            headers: { "content-type": "application/json" },
          });
          reject(await toApiError(res));
        }
      } catch {
        // An answer the API didn't write (a proxy's page, an empty 204): an error, never an
        // endless "Uploading…".
        reject(new ApiError(xhr.status, "UNKNOWN", ""));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "UNKNOWN", ""));
    xhr.ontimeout = () => reject(new ApiError(0, "UNKNOWN", ""));
    xhr.onabort = () => reject(new DOMException("Upload stopped", "AbortError"));
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

export function removeFile(workspaceId: string, attachmentId: string) {
  return unwrap<void>(
    api.api.workspaces[":id"].attachments[":attachmentId"].$delete({
      param: { id: workspaceId, attachmentId },
    }),
  );
}
