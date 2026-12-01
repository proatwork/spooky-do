/**
 * Files on tasks and comments (feature 008 contracts/http-api.md "Files"): upload to built-in
 * storage through the Worker (research R2) or straight to a connected bucket with a permit, then
 * a check (R3); list; download from the file's own location with locked-down headers (R4); remove.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  attachmentName,
  dropboxLinkName,
  formatBytes,
  isDropboxLink,
  MAX_BUILTIN_FILE_BYTES,
  MAX_DIRECT_FILE_BYTES,
  MAX_FILES_PER_COMMENT,
  UPLOAD_PERMIT_SECONDS,
} from "@ppm/shared";
import type { Context } from "hono";
import { StorageError } from "../attachments/s3-store";
import {
  attachmentKey,
  bucketStore,
  builtinStore,
  type StorageLocation,
  storeFor,
} from "../attachments/stores";
import { AttachmentSchema, DirectUploadSchema, TaskFilesSchema } from "../http/attachment-schemas";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { requireRef, taskParams } from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { contentDisposition } from "../lib/content-disposition";
import { newId } from "../lib/ids";
import { SNIFF_BYTES, sniffPreviewType } from "../lib/image-type";
import { publishToProject } from "../live/publish";
import { workspaceAccess } from "../permissions/workspace-access";
import {
  type AddResult,
  addBuiltinFile,
  addDropboxLink,
  addPendingFile,
  completePending,
  discardPending,
  listTaskFiles,
  loadFile,
  pendingFile,
  recordLocationResult,
  removeAttachment,
  type UploadContext,
  uploadContext,
} from "../repositories/attachments";
import { requestVia } from "./via";

/** Server messages are English (constitution XIII); the web app formats sizes itself. */
const MESSAGE_LANGUAGE = "en";
const MAX_TYPE_LENGTH = 255;

const attachmentParams = z.object({ id: z.string(), attachmentId: z.string() });
const binary = z.string().openapi({ format: "binary" });

/** data-model.md `attachment.url`. */
const MAX_LINK_LENGTH = 2000;

const dropboxBody = z.object({
  url: z.string().max(MAX_LINK_LENGTH),
  name: z.string().max(1000).optional(),
  commentId: z.string().optional(),
});

/** A type a header can carry: it's signed into the upload permit (research R3). */
const HEADER_SAFE = /^[\x20-\x7e]*$/;

const directUploadBody = z.object({
  name: z.string().max(1000),
  size: z.number().int().nonnegative(),
  type: z.string().max(MAX_TYPE_LENGTH).regex(HEADER_SAFE).optional(),
  commentId: z.string().optional(),
});

/**
 * Runs a call to a connected bucket, keeping its last error for Admin -> Files (data-model.md
 * `storage_location.last_error`): a failure is recorded and answered with STORAGE_UNAVAILABLE; a
 * success after a failure clears it.
 */
async function onBucket<T>(
  c: Context<AppEnv>,
  location: StorageLocation,
  failing: boolean,
  run: () => Promise<T>,
): Promise<T> {
  try {
    const result = await run();
    if (failing) await recordLocationResult(c.env.DB, location.id, null);
    return result;
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    await recordLocationResult(c.env.DB, location.id, error);
    throw new AppError("STORAGE_UNAVAILABLE");
  }
}

/** The answer for an upload the database refused after the content was stored. */
function refusal(reason: Exclude<AddResult, { ok: true }>["reason"], quota: number): AppError {
  switch (reason) {
    case "quota":
      return new AppError(
        "STORAGE_QUOTA_EXCEEDED",
        { quota },
        { quota: formatBytes(quota, MESSAGE_LANGUAGE) },
      );
    case "commentGone":
      return new AppError("NOT_FOUND");
    case "commentFull":
      return new AppError("VALIDATION_FAILED", {
        reason: "tooManyFiles",
        max: MAX_FILES_PER_COMMENT,
      });
    case "moved":
      // The location changed since the read: the app asks again and gets the new way.
      return new AppError("VALIDATION_FAILED", { reason: "locationChanged" });
    default:
      return new AppError("TASK_ARCHIVED");
  }
}

function tooLarge(limit: number): AppError {
  return new AppError("FILE_TOO_LARGE", { limit }, { limit: formatBytes(limit, MESSAGE_LANGUAGE) });
}

const uploadQuery = z.object({
  name: z.string().max(1000),
  commentId: z.string().optional(),
  type: z.string().max(MAX_TYPE_LENGTH).optional(),
  /** A composer upload before its comment exists (research R5); a posted comment claims it. */
  draft: z.enum(["true", "false"]).optional(),
});

/**
 * Captures the first bytes for the preview sniff and counts the rest as they stream past, so the
 * file is never held whole in memory (research R2).
 */
function sniffing(declared: number): {
  stream: TransformStream<Uint8Array, Uint8Array>;
  head: () => Uint8Array;
  /** True when the body turned out shorter or longer than announced. */
  wrongLength: () => boolean;
} {
  const head = new Uint8Array(SNIFF_BYTES);
  let filled = 0;
  let seen = 0;
  let wrongLength = false;
  const stream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.length;
      if (seen > declared) {
        wrongLength = true;
        controller.error(new Error("The body is longer than announced."));
        return;
      }
      if (filled < SNIFF_BYTES) {
        const take = chunk.subarray(0, SNIFF_BYTES - filled);
        head.set(take, filled);
        filled += take.length;
      }
      controller.enqueue(chunk);
    },
    flush(controller) {
      if (seen !== declared) {
        wrongLength = true;
        controller.error(new Error("The body is shorter than announced."));
      }
    },
  });
  return { stream, head: () => head.subarray(0, filled), wrongLength: () => wrongLength };
}

/** `If-None-Match` as RFC 9110 reads it: `*`, or a list of tags, weak or strong. */
function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

function publish(
  c: Context<AppEnv>,
  type: "ATTACHMENT_ADDED" | "ATTACHMENT_REMOVED",
  w: { projectId: string; projectKey: string; ref: string; attachmentId: string },
) {
  publishToProject(c, {
    type,
    projectId: w.projectId,
    projectKey: w.projectKey,
    ref: w.ref,
    attachmentId: w.attachmentId,
  });
}

const uploadRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/tasks/{ref}/attachments",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    query: uploadQuery,
    body: { content: { "application/octet-stream": { schema: binary } }, required: true },
  },
  responses: {
    201: jsonContent(z.object({ attachment: AttachmentSchema }), "Created"),
    ...errorResponses(401, 403, 404, 409, 413, 422, 503),
  },
});

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/tasks/{ref}/attachments",
  description:
    "List a task's files: name, size and type. File contents and downloads aren't available through these tools.",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: taskParams },
  responses: { 200: jsonContent(TaskFilesSchema), ...errorResponses(401, 404) },
});

const contentRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/attachments/{attachmentId}/content",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: attachmentParams },
  responses: {
    200: { description: "The file", content: { "application/octet-stream": { schema: binary } } },
    304: { description: "Not modified" },
    ...errorResponses(401, 404, 410, 503),
  },
});

const startDirectRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/tasks/{ref}/attachments/uploads",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: { content: { "application/json": { schema: directUploadBody } }, required: true },
  },
  responses: {
    201: jsonContent(DirectUploadSchema, "Created"),
    ...errorResponses(401, 403, 404, 409, 413, 422, 503),
  },
});

const completeRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/attachments/{attachmentId}/complete",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: attachmentParams,
    query: z.object({ draft: z.enum(["true", "false"]).optional() }),
  },
  responses: {
    200: jsonContent(z.object({ attachment: AttachmentSchema })),
    ...errorResponses(401, 403, 404, 409, 422, 503),
  },
});

const linkRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/tasks/{ref}/attachments/links",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: { content: { "application/json": { schema: dropboxBody } }, required: true },
  },
  responses: {
    201: jsonContent(z.object({ attachment: AttachmentSchema }), "Created"),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: "/api/workspaces/{id}/attachments/{attachmentId}",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: { params: attachmentParams },
  responses: { 204: { description: "Removed" }, ...errorResponses(401, 403, 404, 409) },
});

export const attachmentRoutes = new OpenAPIHono<AppEnv>()
  .openapi(uploadRoute, async (c) => {
    const query = c.req.valid("query");
    const commentId = query.commentId ?? null;
    const draft = query.draft === "true";
    if (draft && commentId !== null) {
      throw new AppError("VALIDATION_FAILED", { reason: "draftOnComment" });
    }
    const ctx = await uploadContext(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      commentId,
      MAX_FILES_PER_COMMENT,
    );
    if (ctx.locationId !== null) {
      // A connected bucket takes uploads straight from the browser (research R3).
      throw new AppError("VALIDATION_FAILED", { reason: "directUpload" });
    }
    const declared = Number(c.req.header("content-length"));
    if (!Number.isSafeInteger(declared) || declared < 0) {
      throw new AppError("VALIDATION_FAILED", { reason: "lengthRequired" });
    }
    const limit = Math.min(ctx.maxFileBytes, MAX_BUILTIN_FILE_BYTES);
    if (declared > limit) throw tooLarge(limit);
    if (ctx.usedBytes + declared > ctx.quotaBytes) {
      throw new AppError(
        "STORAGE_QUOTA_EXCEEDED",
        { quota: ctx.quotaBytes },
        { quota: formatBytes(ctx.quotaBytes, MESSAGE_LANGUAGE) },
      );
    }
    const body = c.req.raw.body;
    // An empty file has no body at all.
    if (!body && declared > 0) {
      throw new AppError("VALIDATION_FAILED", { reason: "lengthRequired" });
    }

    const id = newId();
    const key = attachmentKey(c.var.scope.workspaceId, id);
    const store = builtinStore(c.env);
    const sniff = sniffing(declared);
    const discard = () => store.delete(key).catch(() => {});
    try {
      await store.put(key, body ? body.pipeThrough(sniff.stream) : new Uint8Array(0), declared);
    } catch {
      await discard();
      // A body shorter or longer than announced records nothing (spec Edge Cases); anything
      // else is the store failing.
      if (sniff.wrongLength()) throw new AppError("UPLOAD_MISMATCH");
      throw new AppError("STORAGE_UNAVAILABLE");
    }
    let result: Awaited<ReturnType<typeof addBuiltinFile>>;
    try {
      result = await addBuiltinFile(
        c.env.DB,
        c.var.scope,
        ctx,
        {
          id,
          name: attachmentName(query.name),
          type: query.type?.trim() || null,
          previewType: sniffPreviewType(sniff.head()),
          size: declared,
          commentId,
          objectKey: key,
          draft,
        },
        MAX_FILES_PER_COMMENT,
        requestVia(c),
      );
    } catch (error) {
      // No row means nothing would ever purge the content: it goes now.
      await discard();
      throw error;
    }
    if (!result.ok) {
      // Lost the race for the quota or the comment, or archived meanwhile: the content goes.
      await discard();
      throw refusal(result.reason, ctx.quotaBytes);
    }
    // A draft is only the author's until the comment is posted.
    if (!draft) publish(c, "ATTACHMENT_ADDED", { ...ctx, attachmentId: id });
    return c.json({ attachment: result.attachment }, 201);
  })
  .openapi(listRoute, async (c) => {
    const files = await listTaskFiles(c.env.DB, c.var.scope, requireRef(c.req.valid("param").ref));
    // A plugin or an AI client sees that a Dropbox link is there, never where it points
    // (feature 008 FR-030, feature 013 FR-010).
    if (requestVia(c) !== "app") {
      return c.json({ ...files, files: files.files.map((f) => ({ ...f, url: null })) }, 200);
    }
    return c.json(files, 200);
  })
  .openapi(linkRoute, async (c) => {
    const input = c.req.valid("json");
    const typed = input.url.trim();
    if (!isDropboxLink(typed)) throw new AppError("NOT_A_DROPBOX_LINK");
    // Stored as parsed, so what's kept is exactly what was checked.
    const url = new URL(typed).href;
    const commentId = input.commentId ?? null;
    const ctx = await uploadContext(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      commentId,
      MAX_FILES_PER_COMMENT,
    );
    const id = newId();
    const name = input.name?.trim();
    const result = await addDropboxLink(
      c.env.DB,
      c.var.scope,
      ctx,
      { id, name: name ? attachmentName(name) : dropboxLinkName(url), url, commentId },
      MAX_FILES_PER_COMMENT,
      requestVia(c),
    );
    if (!result.ok) throw refusal(result.reason, ctx.quotaBytes);
    publish(c, "ATTACHMENT_ADDED", { ...ctx, attachmentId: id });
    return c.json({ attachment: result.attachment }, 201);
  })
  .openapi(contentRoute, async (c) => {
    const { attachmentId } = c.req.valid("param");
    const file = await loadFile(c.env.DB, c.var.scope, attachmentId);
    const etag = `"${file.attachment.id}"`;
    const preview = file.attachment.previewType;
    const headers = new Headers({
      "content-type": preview ?? "application/octet-stream",
      "content-disposition": contentDisposition(
        preview ? "inline" : "attachment",
        file.attachment.name,
      ),
      // No uploaded file may run as a page in the app's origin (research R4, SC-003).
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
      // Revalidated on every view, so a removed file stops loading at once (FR-006).
      "cache-control": "private, no-cache",
      etag,
    });
    if (matchesEtag(c.req.header("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    let content: ReadableStream | null;
    if (file.location) {
      const location = file.location;
      content = await onBucket(c, location, file.locationFailing, async () =>
        (await bucketStore(c.env, location)).read(file.objectKey),
      );
    } else {
      try {
        content = await (await storeFor(c.env, null)).read(file.objectKey);
      } catch {
        throw new AppError("STORAGE_UNAVAILABLE");
      }
    }
    if (!content) throw new AppError("ATTACHMENT_CONTENT_GONE");
    if (file.attachment.size !== null) headers.set("content-length", String(file.attachment.size));
    return new Response(content, { status: 200, headers });
  })
  .openapi(startDirectRoute, async (c) => {
    const input = c.req.valid("json");
    const commentId = input.commentId ?? null;
    const ctx: UploadContext = await uploadContext(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      commentId,
      MAX_FILES_PER_COMMENT,
    );
    const location = ctx.location;
    if (location === null) {
      // Built-in storage takes the file through the app (research R2).
      throw new AppError("VALIDATION_FAILED", { reason: "builtinUpload" });
    }
    // A connected bucket's owner pays for it: no workspace quota (FR-003).
    if (input.size > MAX_DIRECT_FILE_BYTES) throw tooLarge(MAX_DIRECT_FILE_BYTES);
    const id = newId();
    const key = attachmentKey(c.var.scope.workspaceId, id);
    const type = input.type?.trim() || "application/octet-stream";
    const permit = await onBucket(c, location, ctx.locationFailing, async () =>
      (await bucketStore(c.env, location)).presignPut(key, type, UPLOAD_PERMIT_SECONDS),
    );
    const result = await addPendingFile(
      c.env.DB,
      c.var.scope,
      ctx,
      {
        id,
        name: attachmentName(input.name),
        type: input.type?.trim() || null,
        size: input.size,
        commentId,
        objectKey: key,
      },
      MAX_FILES_PER_COMMENT,
    );
    if (!result.ok) throw refusal(result.reason, ctx.quotaBytes);
    return c.json(
      {
        attachment: result.attachment,
        uploadUrl: permit.url,
        headers: permit.headers,
        expiresAt: Date.now() + UPLOAD_PERMIT_SECONDS * 1000,
      },
      201,
    );
  })
  .openapi(completeRoute, async (c) => {
    const file = await pendingFile(c.env.DB, c.var.scope, c.req.valid("param").attachmentId);
    const draft = c.req.valid("query").draft === "true";
    // A draft has no comment yet (research R5); said before any bucket call.
    if (draft && file.attachment.commentId !== null) {
      throw new AppError("VALIDATION_FAILED", { reason: "draftOnComment" });
    }
    const location = file.location;
    // The stored object must be there, with exactly the announced size: whether a bucket enforces
    // a signed length is unconfirmed, so the app checks (research R3).
    const checked = await onBucket(c, location, file.locationFailing, async () => {
      const store = await bucketStore(c.env, location);
      const head = await store.head(file.objectKey);
      if (head === null) return { kind: "missing" as const };
      if (head.size !== file.size) {
        await store.delete(file.objectKey);
        return { kind: "mismatch" as const };
      }
      const start =
        head.size === 0
          ? null
          : await store.read(file.objectKey, {
              offset: 0,
              length: Math.min(SNIFF_BYTES, head.size),
            });
      const bytes = start ? new Uint8Array(await new Response(start).arrayBuffer()) : null;
      return { kind: "stored" as const, previewType: bytes ? sniffPreviewType(bytes) : null };
    });
    if (checked.kind === "missing") throw new AppError("UPLOAD_MISSING");
    if (checked.kind === "mismatch") {
      await discardPending(c.env.DB, c.var.scope, file.attachment.id);
      throw new AppError("UPLOAD_MISMATCH");
    }
    const completed = await completePending(
      c.env.DB,
      c.var.scope,
      file,
      checked.previewType,
      requestVia(c),
      draft,
    );
    if (!completed.ok) {
      // Refused meanwhile; retention deletes the upload. Completed twice: the first one won.
      if (completed.reason === "archived") throw new AppError("TASK_ARCHIVED");
      throw new AppError("NOT_FOUND");
    }
    const attachment = completed.attachment;
    // A draft is only the author's until its comment is posted.
    if (!draft) publish(c, "ATTACHMENT_ADDED", { ...file, attachmentId: attachment.id });
    return c.json({ attachment }, 200);
  })
  .openapi(removeRoute, async (c) => {
    const removed = await removeAttachment(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").attachmentId,
      requestVia(c),
    );
    publish(c, "ATTACHMENT_REMOVED", removed);
    return c.body(null, 204);
  });
