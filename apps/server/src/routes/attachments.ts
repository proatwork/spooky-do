/**
 * Files on tasks and comments (feature 008 contracts/http-api.md "Files"): upload to built-in
 * storage through the Worker (research R2), list, download with locked-down headers (R4), remove.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  attachmentName,
  formatBytes,
  MAX_BUILTIN_FILE_BYTES,
  MAX_FILES_PER_COMMENT,
} from "@ppm/shared";
import type { Context } from "hono";
import { attachmentKey, storeFor } from "../attachments/stores";
import { AttachmentSchema, TaskFilesSchema } from "../http/attachment-schemas";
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
  addBuiltinFile,
  listTaskFiles,
  loadFile,
  removeAttachment,
  uploadContext,
} from "../repositories/attachments";
import { requestVia } from "./via";

/** Server messages are English (constitution XIII); the web app formats sizes itself. */
const MESSAGE_LANGUAGE = "en";
const MAX_TYPE_LENGTH = 255;

const attachmentParams = z.object({ id: z.string(), attachmentId: z.string() });
const binary = z.string().openapi({ format: "binary" });

const uploadQuery = z.object({
  name: z.string().max(1000),
  commentId: z.string().optional(),
  type: z.string().max(MAX_TYPE_LENGTH).optional(),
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
    if (declared > limit) {
      throw new AppError(
        "FILE_TOO_LARGE",
        { limit },
        { limit: formatBytes(limit, MESSAGE_LANGUAGE) },
      );
    }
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
    const store = storeFor(c.env, null);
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
      switch (result.reason) {
        case "quota":
          throw new AppError(
            "STORAGE_QUOTA_EXCEEDED",
            { quota: ctx.quotaBytes },
            { quota: formatBytes(ctx.quotaBytes, MESSAGE_LANGUAGE) },
          );
        case "commentGone":
          throw new AppError("NOT_FOUND");
        case "commentFull":
          throw new AppError("VALIDATION_FAILED", {
            reason: "tooManyFiles",
            max: MAX_FILES_PER_COMMENT,
          });
        default:
          throw new AppError("TASK_ARCHIVED");
      }
    }
    publish(c, "ATTACHMENT_ADDED", { ...ctx, attachmentId: id });
    return c.json({ attachment: result.attachment }, 201);
  })
  .openapi(listRoute, async (c) => {
    const files = await listTaskFiles(c.env.DB, c.var.scope, requireRef(c.req.valid("param").ref));
    return c.json(files, 200);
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
    try {
      content = await storeFor(c.env, file.locationId).read(file.objectKey);
    } catch {
      throw new AppError("STORAGE_UNAVAILABLE");
    }
    if (!content) throw new AppError("ATTACHMENT_CONTENT_GONE");
    if (file.attachment.size !== null) headers.set("content-length", String(file.attachment.size));
    return new Response(content, { status: 200, headers });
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
