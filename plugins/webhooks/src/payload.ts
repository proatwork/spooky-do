/**
 * The webhook payload, version 1 (feature 012 spec Clarifications "Payload"). The generated
 * reference renders this schema (`docs/plugins/schemas/webhook-payload.json`) and its example, so
 * every field carries a description. Receivers build against it: add fields, never remove them.
 */
import { pluginEventSchema, STATUS_CATEGORIES } from "@ppm/shared";
import { z } from "zod";

export const WEBHOOK_PAYLOAD_VERSION = 1;
/** Comment bodies are cut at this many characters (code points). */
export const WEBHOOK_COMMENT_MAX_CHARS = 2000;

/** The request headers, as the reference lists them. */
export const WEBHOOK_HEADERS = {
  signature: "PPM-Signature",
  event: "PPM-Event",
  eventId: "PPM-Event-Id",
  test: "PPM-Test",
} as const;
export const WEBHOOK_USER_AGENT = "PPM-Webhooks/1";

const category = z.enum(STATUS_CATEGORIES);

export const webhookPayloadSchema = z
  .object({
    version: z.literal(WEBHOOK_PAYLOAD_VERSION).describe("The payload version."),
    id: z
      .string()
      .describe(
        "The event ID: the same on every attempt and redelivery. Drop ones you've handled.",
      ),
    event: z.string().describe("The event name, e.g. `task.status_changed`."),
    occurredAt: z.number().describe("When the change happened, epoch milliseconds."),
    sequence: z
      .number()
      .describe("Per task or project; a higher one is newer. Events can arrive in any order."),
    test: z.boolean().describe("True for a test an admin sent; its IDs don't exist."),
    workspace: z.object({ id: z.string() }).describe("The workspace."),
    project: z
      .object({ id: z.string(), key: z.string(), name: z.string() })
      .nullable()
      .describe("The project. Null on test events, or when it can't be read any more."),
    actor: z
      .object({
        id: z.string(),
        name: z.string().nullable(),
        via: z.enum(["app", "api", "mcp", "plugin"]),
      })
      .describe("Who made the change, and through what."),
    subject: pluginEventSchema.shape.subject.describe(
      "What changed: a task or a project, with its ID and its number or key.",
    ),
    data: z
      .record(z.string(), z.unknown())
      .describe("The event's IDs and changed fields, as the event catalog documents them."),
    task: z
      .object({
        id: z.string(),
        ref: z.string().describe("The task number, e.g. `PLAT-7`."),
        title: z.string(),
        status: z.string().describe("The column it's in now (it may have moved again since)."),
        statusCategory: category,
        toStatus: z
          .string()
          .nullable()
          .describe("`task.status_changed`: the column this change moved it to."),
        toStatusCategory: category.nullable(),
        fromStatus: z.string().nullable().describe("`task.status_changed`: the column it left."),
        fromStatusCategory: category.nullable(),
        priority: z.string(),
        fromPriority: z.string().nullable().describe("`task.priority_changed`: the old priority."),
        parentId: z.string().nullable(),
        depth: z.int().positive().describe("1 for a top-level task, 2 for its subtask, …"),
      })
      .nullable()
      .describe("The task as it is now. Null for project events and when it can't be read."),
    comment: z
      .object({
        id: z.string(),
        body: z.string().nullable().describe("Markdown, cut at 2,000 characters."),
        truncated: z.boolean(),
      })
      .nullable()
      .describe("`comment.created` only."),
    attachment: z
      .object({
        id: z.string(),
        kind: z.enum(["file", "dropbox"]).describe("A stored file, or a link to a Dropbox file."),
        name: z.string(),
        size: z.number().nullable().describe("Bytes; null for a Dropbox link."),
        type: z.string().nullable().describe("The type the uploader's browser gave, if any."),
      })
      .nullable()
      .describe(
        "`attachment.added` and `attachment.removed` only. Never the content, a download address or the Dropbox link; `url` opens the task.",
      ),
    summary: z.string().describe("One plain-English sentence saying what happened."),
    url: z.string().describe("The task or project in the app."),
  })
  .describe("The JSON body of every webhook request.");

export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

export const examplePayload: WebhookPayload = {
  version: WEBHOOK_PAYLOAD_VERSION,
  id: "0e8f6c2b9d4a4f0b8c1d2e3f4a5b6c7d:task.status_changed",
  event: "task.status_changed",
  occurredAt: 1_796_083_200_000,
  sequence: 12,
  test: false,
  workspace: { id: "w1" },
  project: { id: "p1", key: "PLAT", name: "Platform" },
  actor: { id: "u1", name: "Bo", via: "app" },
  subject: { type: "task", id: "t1", ref: "PLAT-7" },
  data: {
    taskId: "t1",
    columnId: "c3",
    fromColumnId: "c2",
    fromCategory: "in_progress",
    category: "done",
  },
  task: {
    id: "t1",
    ref: "PLAT-7",
    title: "Fix login",
    status: "Done",
    statusCategory: "done",
    toStatus: "Done",
    toStatusCategory: "done",
    fromStatus: "In progress",
    fromStatusCategory: "in_progress",
    priority: "high",
    fromPriority: null,
    parentId: null,
    depth: 1,
  },
  comment: null,
  attachment: null,
  summary: "Bo moved PLAT-7 “Fix login” from In progress to Done.",
  url: "https://ppm.example.com/workspace/w1/t/PLAT-7",
};
