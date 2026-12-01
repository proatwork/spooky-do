/**
 * The event catalog (constitution V; feature 011 research R7). Every catalog event is listed with
 * its version, whether it fires yet, its trigger, its payload schema and example, and the scopes
 * a plugin needs to act on it. `deriveEvents` turns one recorded change (`change_event`) into the
 * catalog events it raises. The plugin reference is generated from this file.
 */
import { z } from "zod";
import type { PluginScope } from "./plugins";
import { DONE_CATEGORIES, STATUS_CATEGORIES, type StatusCategory } from "./projects";

const id = z.string();
const nullableId = z.string().nullable();
const category = z.enum(STATUS_CATEGORIES);

export interface CatalogEntry {
  name: string;
  version: number;
  /** `reserved`: documented, not fired yet (spec Clarifications). */
  status: "fires" | "reserved";
  trigger: string;
  /** Whether imports, bulk edits (009 re-maps) and other plugins fire it. */
  firedBy: string;
  data: z.ZodType;
  example: Record<string, unknown>;
  scopes: readonly PluginScope[];
}

const ANYONE = "Any change through the app, the API, MCP or a plugin, including bulk changes.";

export const EVENT_CATALOG = [
  {
    name: "project.created",
    version: 1,
    status: "fires",
    trigger: "A project is created.",
    firedBy: ANYONE,
    data: z.object({ projectId: id, key: z.string(), name: z.string() }),
    example: { projectId: "p1", key: "ONB", name: "Onboarding" },
    scopes: ["projects:read"],
  },
  {
    name: "project.updated",
    version: 1,
    status: "fires",
    trigger: "A project's name, description or board setting changes.",
    firedBy: ANYONE,
    data: z.object({ projectId: id, changed: z.array(z.string()) }),
    example: { projectId: "p1", changed: ["name"] },
    scopes: ["projects:read"],
  },
  {
    name: "project.archived",
    version: 1,
    status: "fires",
    trigger: "A project is archived.",
    firedBy: ANYONE,
    data: z.object({ projectId: id }),
    example: { projectId: "p1" },
    scopes: ["projects:read"],
  },
  {
    name: "project.deleted",
    version: 1,
    status: "reserved",
    trigger: "Reserved: projects are archived, never deleted, today.",
    firedBy: "—",
    data: z.object({ projectId: id }),
    example: { projectId: "p1" },
    scopes: ["projects:read"],
  },
  {
    name: "project.workflow_changed",
    version: 1,
    status: "fires",
    trigger: "A project switches template, detaches to its own columns, or links back (009).",
    firedBy: ANYONE,
    data: z.object({
      projectId: id,
      kind: z.enum(["detached", "linked"]),
      fromTemplateId: id,
      toTemplateId: id,
    }),
    example: { projectId: "p1", kind: "linked", fromTemplateId: "t1", toTemplateId: "t2" },
    scopes: ["projects:read"],
  },
  {
    name: "task.created",
    version: 1,
    status: "fires",
    trigger: "A task or subtask is created.",
    firedBy: ANYONE,
    data: z.object({
      taskId: id,
      columnId: id,
      parentId: nullableId,
      depth: z
        .int()
        .positive()
        .nullable()
        .describe("1 for a top-level task, 2 for its subtask, and so on. Null before 012."),
    }),
    example: { taskId: "t1", columnId: "c1", parentId: null, depth: 1 },
    scopes: ["tasks:read"],
  },
  {
    name: "task.updated",
    version: 1,
    status: "fires",
    trigger: "A task's title, description, priority or due date changes.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, changed: z.array(z.string()) }),
    example: { taskId: "t1", changed: ["title", "dueDate"] },
    scopes: ["tasks:read"],
  },
  {
    name: "task.moved",
    version: 1,
    status: "fires",
    trigger:
      "A task moves to another column or position. `reason` is set when a workflow change moved it (removed, category, detached, linked).",
    firedBy: `${ANYONE} 009's workflow re-maps fire it once per task.`,
    data: z.object({
      taskId: id,
      columnId: id,
      fromColumnId: nullableId,
      reason: z.enum(["removed", "category", "detached", "linked"]).nullable(),
    }),
    example: { taskId: "t1", columnId: "c2", fromColumnId: "c1", reason: null },
    scopes: ["tasks:read"],
  },
  {
    name: "task.status_changed",
    version: 1,
    status: "fires",
    trigger: "A move changes the task's status category.",
    firedBy: ANYONE,
    data: z.object({
      taskId: id,
      columnId: id,
      fromColumnId: nullableId,
      fromCategory: category,
      category,
    }),
    example: {
      taskId: "t1",
      columnId: "c2",
      fromColumnId: "c1",
      fromCategory: "todo",
      category: "in_progress",
    },
    scopes: ["tasks:read"],
  },
  {
    name: "task.completed",
    version: 1,
    status: "fires",
    trigger: "A task enters a done or cancelled column.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, columnId: id, category }),
    example: { taskId: "t1", columnId: "c3", category: "done" },
    scopes: ["tasks:read"],
  },
  {
    name: "task.reopened",
    version: 1,
    status: "fires",
    trigger: "A task leaves done or cancelled for an open column.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, columnId: id, category }),
    example: { taskId: "t1", columnId: "c1", category: "todo" },
    scopes: ["tasks:read"],
  },
  {
    name: "task.priority_changed",
    version: 1,
    status: "fires",
    trigger: "A task's priority changes.",
    firedBy: ANYONE,
    data: z.object({
      taskId: id,
      priority: z.string(),
      fromPriority: z.string().nullable().describe("Null before 012."),
    }),
    example: { taskId: "t1", priority: "high", fromPriority: "medium" },
    scopes: ["tasks:read"],
  },
  {
    name: "task.reparented",
    version: 1,
    status: "fires",
    trigger: "A task moves under another parent or to the top level.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, parentId: nullableId, fromParentId: nullableId }),
    example: { taskId: "t2", parentId: "t1", fromParentId: null },
    scopes: ["tasks:read"],
  },
  {
    name: "task.assigned",
    version: 1,
    status: "fires",
    trigger: "A person is assigned to a task; one event per person.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, userId: id }),
    example: { taskId: "t1", userId: "u1" },
    scopes: ["tasks:read", "members:read"],
  },
  {
    name: "task.unassigned",
    version: 1,
    status: "fires",
    trigger: "A person is unassigned from a task; one event per person.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, userId: id }),
    example: { taskId: "t1", userId: "u1" },
    scopes: ["tasks:read", "members:read"],
  },
  {
    name: "task.deleted",
    version: 1,
    status: "reserved",
    trigger: "Reserved: tasks are archived, never deleted, today.",
    firedBy: "—",
    data: z.object({ taskId: id }),
    example: { taskId: "t1" },
    scopes: ["tasks:read"],
  },
  {
    name: "comment.created",
    version: 1,
    status: "fires",
    trigger: "A comment is posted on a task, or a reply under one (feature 008).",
    firedBy: ANYONE,
    data: z.object({
      taskId: id,
      commentId: id,
      parentId: id.nullable().describe("The comment a reply sits under; null for a comment."),
    }),
    example: { taskId: "t1", commentId: "m1", parentId: null },
    scopes: ["comments:read"],
  },
  {
    name: "comment.updated",
    version: 1,
    status: "fires",
    trigger: "A comment is edited.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, commentId: id }),
    example: { taskId: "t1", commentId: "m1" },
    scopes: ["comments:read"],
  },
  {
    name: "comment.deleted",
    version: 1,
    status: "fires",
    trigger: "A comment is deleted (its text is gone; the API answers it as deleted).",
    firedBy: ANYONE,
    data: z.object({ taskId: id, commentId: id }),
    example: { taskId: "t1", commentId: "m1" },
    scopes: ["comments:read"],
  },
  {
    name: "attachment.added",
    version: 1,
    status: "fires",
    trigger:
      "A file or a Dropbox link is attached to a task or to one of its comments (feature 008). A comment's pasted images fire when the comment is posted.",
    firedBy: ANYONE,
    data: z.object({
      taskId: id,
      attachmentId: id,
      commentId: id.nullable().describe("The comment it's on; null for the task's own files."),
    }),
    example: { taskId: "t1", attachmentId: "a1", commentId: null },
    scopes: ["tasks:read"],
  },
  {
    name: "attachment.removed",
    version: 1,
    status: "fires",
    trigger:
      "A file or a Dropbox link is removed, also when the comment it was on is deleted (feature 008).",
    firedBy: ANYONE,
    data: z.object({
      taskId: id,
      attachmentId: id,
      commentId: id.nullable().describe("The comment it was on; null for the task's own files."),
    }),
    example: { taskId: "t1", attachmentId: "a1", commentId: null },
    scopes: ["tasks:read"],
  },
  {
    name: "label.attached",
    version: 1,
    status: "fires",
    trigger: "A label is added to a task.",
    firedBy: ANYONE,
    data: z.object({ taskId: id, labelId: id }),
    example: { taskId: "t1", labelId: "l1" },
    scopes: ["tasks:read", "labels:read"],
  },
  {
    name: "label.detached",
    version: 1,
    status: "fires",
    trigger: "A label is removed from a task (not when a whole label is deleted).",
    firedBy: ANYONE,
    data: z.object({ taskId: id, labelId: id }),
    example: { taskId: "t1", labelId: "l1" },
    scopes: ["tasks:read", "labels:read"],
  },
  {
    name: "member.joined",
    version: 1,
    status: "reserved",
    trigger: "Reserved: membership changes don't go through the outbox yet.",
    firedBy: "—",
    data: z.object({ userId: id }),
    example: { userId: "u1" },
    scopes: ["members:read"],
  },
  {
    name: "member.removed",
    version: 1,
    status: "reserved",
    trigger: "Reserved: membership changes don't go through the outbox yet.",
    firedBy: "—",
    data: z.object({ userId: id }),
    example: { userId: "u1" },
    scopes: ["members:read"],
  },
  {
    name: "workflow.updated",
    version: 1,
    status: "reserved",
    trigger: "Reserved: template changes are audited (009), not yet in the outbox.",
    firedBy: "—",
    data: z.object({ templateId: id }),
    example: { templateId: "t1" },
    scopes: ["projects:read"],
  },
  {
    name: "time_entry.created",
    version: 1,
    status: "reserved",
    trigger: "Reserved: time tracking doesn't exist yet.",
    firedBy: "—",
    data: z.object({ taskId: id, timeEntryId: id }),
    example: { taskId: "t1", timeEntryId: "e1" },
    scopes: ["tasks:read"],
  },
] as const satisfies readonly CatalogEntry[];

export type CatalogEventName = (typeof EVENT_CATALOG)[number]["name"];
export const CATALOG_EVENT_NAMES = EVENT_CATALOG.map((e) => e.name) as CatalogEventName[];
export const FIRED_EVENT_NAMES = EVENT_CATALOG.filter((e) => e.status === "fires").map(
  (e) => e.name,
) as CatalogEventName[];

/** The envelope every delivered event has (research R10). */
export const pluginEventSchema = z.object({
  id: z.string().describe("Idempotency key: the same for every delivery of this event."),
  name: z.string(),
  version: z.number(),
  occurredAt: z.number().describe("Epoch milliseconds."),
  sequence: z.number().describe("Per subject; a higher one is newer. Drop older ones you've seen."),
  workspaceId: z.string(),
  projectId: z.string().nullable(),
  subject: z.object({
    type: z.enum(["project", "task"]),
    id: z.string(),
    ref: z
      .string()
      .nullable()
      .describe(
        "What the API takes in paths: the task number (`ONB-12`) or the project key (`ONB`). Null if the subject is gone.",
      ),
  }),
  actor: z.object({ userId: z.string(), via: z.enum(["app", "api", "mcp", "plugin"]) }),
  data: z.record(z.string(), z.unknown()),
});
export type PluginEvent = z.infer<typeof pluginEventSchema>;

/** A recorded change, as the drain reads it (`change_event`). */
export interface RecordedChange {
  id: string;
  action: string;
  changes: Record<string, unknown>;
  sequence: number;
  workspaceId: string;
  projectId: string | null;
  subjectType: "project" | "task";
  subjectId: string;
  /** The task number or project key, for API paths (read by the drain). */
  subjectRef?: string | null;
  actorId: string;
  via: "app" | "api" | "mcp" | "plugin";
  createdAt: number;
}

export interface DerivedEvent {
  /** Idempotency key (research R7). */
  key: string;
  name: CatalogEventName;
  version: number;
  data: Record<string, unknown>;
}

const str = (v: unknown) => (typeof v === "string" ? v : null);
const ids = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const isDone = (c: StatusCategory | null) => c !== null && DONE_CATEGORIES.includes(c);
const asCategory = (v: unknown): StatusCategory | null =>
  (STATUS_CATEGORIES as readonly unknown[]).includes(v) ? (v as StatusCategory) : null;

/**
 * The catalog events one recorded change raises (research R7). `categoryOf` reads a column's
 * category, for moves recorded before 011 added the categories to the change.
 */
export function deriveEvents(
  change: RecordedChange,
  categoryOf: (columnId: string) => StatusCategory | null = () => null,
): DerivedEvent[] {
  const c = change.changes;
  const one = (
    name: CatalogEventName,
    data: Record<string, unknown>,
    suffix = "",
  ): DerivedEvent => ({
    key: `${change.id}:${name}${suffix}`,
    name,
    version: 1,
    data,
  });
  const taskId = change.subjectId;
  switch (change.action) {
    case "project.created":
      return [
        one("project.created", { projectId: change.subjectId, key: str(c.key), name: str(c.name) }),
      ];
    case "project.updated":
      return [one("project.updated", { projectId: change.subjectId, changed: Object.keys(c) })];
    case "project.archived":
      return [one("project.archived", { projectId: change.subjectId })];
    case "project.workflow_changed":
      return [
        one("project.workflow_changed", {
          projectId: change.subjectId,
          kind: str(c.kind),
          fromTemplateId: str(c.fromTemplateId),
          toTemplateId: str(c.toTemplateId),
        }),
      ];
    case "task.created":
      return [
        one("task.created", {
          taskId,
          columnId: str(c.columnId),
          parentId: str(c.parentId),
          depth: typeof c.depth === "number" ? c.depth : null,
        }),
      ];
    case "task.updated": {
      const changed = Object.keys(c).filter((k) => !k.startsWith("from"));
      const out = [one("task.updated", { taskId, changed })];
      if (str(c.priority) !== null)
        out.push(
          one("task.priority_changed", {
            taskId,
            priority: c.priority,
            fromPriority: str(c.fromPriority),
          }),
        );
      return out;
    }
    case "task.moved": {
      const columnId = str(c.columnId);
      const fromColumnId = str(c.fromColumnId);
      const out = [
        one("task.moved", {
          taskId,
          columnId,
          fromColumnId,
          reason: str(c.reason),
        }),
      ];
      const to = asCategory(c.category) ?? (columnId ? categoryOf(columnId) : null);
      const from = asCategory(c.fromCategory) ?? (fromColumnId ? categoryOf(fromColumnId) : null);
      if (to !== null && from !== null && to !== from) {
        out.push(
          one("task.status_changed", {
            taskId,
            columnId,
            fromColumnId,
            fromCategory: from,
            category: to,
          }),
        );
        if (isDone(to) && !isDone(from))
          out.push(one("task.completed", { taskId, columnId, category: to }));
        if (!isDone(to) && isDone(from))
          out.push(one("task.reopened", { taskId, columnId, category: to }));
      }
      return out;
    }
    case "task.reparented":
      return [
        one("task.reparented", {
          taskId,
          parentId: str(c.parentId),
          fromParentId: str(c.fromParentId),
        }),
      ];
    case "task.assignees_changed":
      return [
        ...ids(c.added).map((userId) => one("task.assigned", { taskId, userId }, `:${userId}`)),
        ...ids(c.removed).map((userId) => one("task.unassigned", { taskId, userId }, `:${userId}`)),
      ];
    case "comment.created":
      return [
        one("comment.created", {
          taskId,
          commentId: str(c.commentId),
          parentId: typeof c.parentId === "string" ? c.parentId : null,
        }),
      ];
    // Feature 008 research R9: IDs only; the name, size and type are in the event's details.
    case "attachment.added":
    case "attachment.removed":
      return [
        one(change.action, {
          taskId,
          attachmentId: str(c.attachmentId),
          commentId: typeof c.commentId === "string" ? c.commentId : null,
        }),
      ];
    case "comment.edited":
      return [one("comment.updated", { taskId, commentId: str(c.commentId) })];
    case "comment.deleted":
      return [one("comment.deleted", { taskId, commentId: str(c.commentId) })];
    case "label.attached":
      return [one("label.attached", { taskId, labelId: str(c.labelId) })];
    case "label.detached":
      return [one("label.detached", { taskId, labelId: str(c.labelId) })];
    default:
      return [];
  }
}

/** The event as sent to a plugin. */
export function toPluginEvent(change: RecordedChange, derived: DerivedEvent): PluginEvent {
  return {
    id: derived.key,
    name: derived.name,
    version: derived.version,
    occurredAt: change.createdAt,
    sequence: change.sequence,
    workspaceId: change.workspaceId,
    projectId: change.projectId,
    subject: { type: change.subjectType, id: change.subjectId, ref: change.subjectRef ?? null },
    actor: { userId: change.actorId, via: change.via },
    data: derived.data,
  };
}
