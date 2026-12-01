/**
 * Event details (feature 012 research R8): what `GET /api/plugin/events/{eventId}` answers with
 * the `events:read` scope. One read gives a plugin the names, a sentence and a link for an event
 * it was sent, so a burst of events stays inside its rate limit. Fields the token's other scopes
 * don't cover are null.
 */
import { z } from "zod";
import { STATUS_CATEGORIES } from "./projects";

const category = z.enum(STATUS_CATEGORIES);

export const eventDetailsSchema = z
  .object({
    event: z.object({ id: z.string(), name: z.string() }),
    actor: z
      .object({
        id: z.string(),
        name: z.string(),
        via: z.enum(["app", "api", "mcp", "plugin"]),
      })
      .describe("Who made the change."),
    project: z
      .object({ id: z.string(), key: z.string(), name: z.string() })
      .nullable()
      .describe("The project. Null without `projects:read` or `tasks:read`."),
    task: z
      .object({
        id: z.string(),
        ref: z.string(),
        title: z.string(),
        columnId: z.string(),
        status: z.string().describe("The column's name now."),
        statusCategory: category,
        toStatus: z
          .string()
          .nullable()
          .describe("`task.status_changed` only: the column this change moved it to."),
        toStatusCategory: category.nullable(),
        fromColumnId: z.string().nullable(),
        fromStatus: z.string().nullable().describe("`task.status_changed` only: the old column."),
        fromStatusCategory: category.nullable(),
        priority: z.string(),
        fromPriority: z.string().nullable().describe("`task.priority_changed` only."),
        parentId: z.string().nullable(),
        depth: z.int().positive(),
        archived: z.boolean(),
      })
      .nullable()
      .describe("The task, as it is now. Null for project events, or without `tasks:read`."),
    comment: z
      .object({ id: z.string(), body: z.string().nullable() })
      .nullable()
      .describe(
        "Comment events only. `body` is null without `comments:read`, or once the comment is deleted.",
      ),
    attachment: z
      .object({
        id: z.string(),
        kind: z.enum(["file", "dropbox"]),
        name: z.string(),
        size: z.number().nullable().describe("Bytes; null for a Dropbox link."),
        type: z.string().nullable().describe("The type the uploader's browser gave, if any."),
      })
      .nullable()
      .describe(
        "`attachment.*` events only, with `tasks:read`. Never the content, a download address or a Dropbox link (feature 008 FR-030).",
      ),
    summary: z.string().describe("One English sentence saying what happened."),
    url: z.string().describe("The task or project in the app."),
  })
  .describe("The details of one event a plugin was sent.");

export type EventDetails = z.infer<typeof eventDetailsSchema>;
