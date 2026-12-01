/** OpenAPI shapes for files (feature 008 contracts/http-api.md "Shapes"). */
import { z } from "@hono/zod-openapi";
import { PREVIEW_TYPES } from "@ppm/shared";

export const AttachmentSchema = z
  .object({
    id: z.string(),
    kind: z.enum(["file", "dropbox"]),
    name: z.string(),
    type: z.string().nullable(),
    previewType: z.enum(PREVIEW_TYPES).nullable(),
    size: z.number().nullable(),
    commentId: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.number(),
    url: z.string().nullable(),
  })
  .openapi("Attachment");

export const TaskFilesSchema = z
  .object({
    files: z.array(AttachmentSchema),
    maxFileBytes: z.number(),
    usage: z.object({ used: z.number(), quota: z.number() }).nullable(),
  })
  .openapi("TaskFiles");
