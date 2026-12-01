/**
 * Event details for plugins (feature 012 research R8): the event re-derived from its recorded
 * change, with names, one English sentence and a link. Fields the token's scopes don't cover are
 * null.
 */
import {
  deriveEvents,
  type EventDetails,
  type PluginScope,
  type StatusCategory,
} from "@ppm/shared";
import { t } from "../i18n";
import type { EventRows } from "../repositories/event-details";

const str = (v: unknown) => (typeof v === "string" ? v : null);

function summary(name: string, rows: EventRows, data: Record<string, unknown>): string {
  const person = rows.change.actorName;
  const task = rows.task
    ? t("eventSummary.task", { ref: rows.task.ref, title: rows.task.title })
    : t("eventSummary.aTask");
  switch (name) {
    case "project.created":
      return rows.project
        ? t("eventSummary.projectCreated", {
            person,
            key: rows.project.key,
            name: rows.project.name,
          })
        : t("eventSummary.projectCreatedUnnamed", { person });
    case "task.created":
      return t("eventSummary.taskCreated", { person, task });
    case "comment.created":
      return t("eventSummary.commented", { person, task });
    case "attachment.added":
    case "attachment.removed": {
      // The name survives a purge in the change itself (research R10), and like the file it's
      // shown only to a plugin that reads tasks (`visible.task` is null otherwise).
      const file = rows.attachment?.name ?? (rows.task ? str(rows.change.changes.name) : null);
      if (!file) return t("eventSummary.changed", { person, task });
      return name === "attachment.added"
        ? t("eventSummary.attached", { person, file, task })
        : t("eventSummary.removedFile", { person, file, task });
    }
    case "task.priority_changed":
      return str(data.fromPriority)
        ? t("eventSummary.priorityChanged", {
            person,
            task,
            from: str(data.fromPriority),
            to: str(data.priority),
          })
        : t("eventSummary.prioritySet", { person, task, to: str(data.priority) });
    case "task.status_changed":
      return t("eventSummary.moved", {
        person,
        task,
        from: rows.fromColumn?.name ?? str(data.fromCategory),
        // Where this change moved it, even if it has moved again since (advisor finding).
        to: rows.toColumn?.name ?? str(data.category),
      });
    default:
      return t("eventSummary.changed", { person, task });
  }
}

/**
 * The details of `eventId`, or null when its change no longer raises that event. `origin` is
 * the deployment's address the plugin called, for the link.
 */
export function eventDetails(
  eventId: string,
  rows: EventRows,
  scopes: readonly PluginScope[],
  origin: string,
): EventDetails | null {
  const derived = deriveEvents({
    id: rows.change.id,
    action: rows.change.action,
    changes: rows.change.changes,
    sequence: rows.change.sequence,
    workspaceId: rows.change.workspaceId,
    projectId: rows.change.projectId,
    subjectType: rows.change.subjectType,
    subjectId: rows.change.subjectId,
    actorId: rows.change.actorId,
    via: rows.change.via,
    createdAt: rows.change.createdAt,
  }).find((e) => e.key === eventId);
  if (!derived) return null;

  const can = (scope: PluginScope) => scopes.includes(scope);
  const readsTasks = can("tasks:read");
  const data = derived.data;
  const task =
    readsTasks && rows.task
      ? {
          ...rows.task,
          fromColumnId: derived.name === "task.status_changed" ? str(data.fromColumnId) : null,
          fromStatus:
            derived.name === "task.status_changed" ? (rows.fromColumn?.name ?? null) : null,
          fromStatusCategory:
            derived.name === "task.status_changed"
              ? ((str(data.fromCategory) as StatusCategory | null) ?? null)
              : null,
          toStatus: derived.name === "task.status_changed" ? (rows.toColumn?.name ?? null) : null,
          toStatusCategory:
            derived.name === "task.status_changed"
              ? ((str(data.category) as StatusCategory | null) ?? null)
              : null,
          fromPriority: derived.name === "task.priority_changed" ? str(data.fromPriority) : null,
        }
      : null;
  // Only what the token's scopes cover, for the summary and the link too (review finding).
  const visible: EventRows = {
    ...rows,
    project: can("projects:read") || readsTasks ? rows.project : null,
    task: readsTasks ? rows.task : null,
    attachment: readsTasks ? rows.attachment : null,
    fromColumn: readsTasks ? rows.fromColumn : null,
    toColumn: readsTasks ? rows.toColumn : null,
  };
  const workspace = `${origin}/workspace/${encodeURIComponent(rows.change.workspaceId)}`;
  const url = visible.task
    ? `${workspace}/t/${encodeURIComponent(visible.task.ref)}`
    : visible.project
      ? `${workspace}/p/${encodeURIComponent(visible.project.key)}`
      : workspace;
  return {
    event: { id: eventId, name: derived.name },
    actor: { id: rows.change.actorId, name: rows.change.actorName, via: rows.change.via },
    project: visible.project,
    task,
    comment:
      derived.name.startsWith("comment.") && (readsTasks || can("comments:read"))
        ? {
            id: str(data.commentId) ?? "",
            body: can("comments:read") ? (rows.comment?.body ?? null) : null,
          }
        : null,
    // A file's name, size and type, never its content or a Dropbox address (FR-030).
    attachment:
      derived.name.startsWith("attachment.") && visible.attachment ? visible.attachment : null,
    summary: summary(derived.name, visible, data),
    url,
  };
}
