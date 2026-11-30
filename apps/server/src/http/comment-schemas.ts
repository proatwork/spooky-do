/** OpenAPI shapes for comments and activity (feature 004 contracts/http-api.md "Shapes"). */
import { z } from "@hono/zod-openapi";
import { CHANGE_VIA } from "@ppm/shared";

export const CommentSchema = z
  .object({
    id: z.string(),
    taskId: z.string(),
    authorId: z.string(),
    body: z.string().nullable(),
    createdAt: z.number(),
    editedAt: z.number().nullable(),
    deletedAt: z.number().nullable(),
    deletedBy: z.string().nullable(),
    mentions: z.array(z.string()),
  })
  .openapi("Comment");

export const PersonSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    image: z.string().nullable(),
    inWorkspace: z.boolean(),
  })
  .openapi("Person");

export const TimelineEntrySchema = z
  .object({
    id: z.string(),
    sequence: z.number(),
    at: z.number(),
    kind: z.enum(["comment", "change"]),
    action: z.string(),
    actorId: z.string(),
    via: z.enum(CHANGE_VIA),
    changes: z.record(z.string(), z.unknown()),
    comment: CommentSchema.optional(),
  })
  .openapi("TimelineEntry");

export const ActivityEntrySchema = TimelineEntrySchema.extend({
  task: z.object({ id: z.string(), ref: z.string(), title: z.string() }).nullable(),
  excerpt: z.string().optional(),
}).openapi("ActivityEntry");

const maps = {
  nextCursor: z.string().nullable(),
  people: z.record(z.string(), PersonSchema),
  tasks: z.record(z.string(), z.object({ ref: z.string(), title: z.string() })),
  // Feature 009 research R6: names of the columns entries refer to, removed ones too.
  columns: z.record(z.string(), z.object({ name: z.string() })),
};

export const TimelinePageSchema = z
  .object({ items: z.array(TimelineEntrySchema), ...maps })
  .openapi("TimelinePage");

export const ActivityPageSchema = z
  .object({ items: z.array(ActivityEntrySchema), ...maps })
  .openapi("ActivityPage");

/**
 * A comment write's body. The text is checked in the handler, not here, so a refusal can say
 * why and how long it was (contracts/http-api.md `VALIDATION_FAILED`, research R12).
 */
export const CommentBodySchema = z.object({ body: z.string() });

export const timelineQuery = z.object({
  cursor: z.string().optional(),
  filter: z.enum(["all", "comments"]).optional(),
});

/** Feature 006 research R7: load from the newest entry down to a deep-linked one. */
export const taskTimelineQuery = timelineQuery.extend({
  through: z.coerce.number().int().positive().optional(),
});

export const commentParams = z.object({ id: z.string(), commentId: z.string() });
