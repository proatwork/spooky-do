/**
 * Who hears about a change (feature 006 research R4, spec FR-001–FR-010). Pure: the drain loads
 * the context, calls `fanOut` once per event in order, and applies the follows it returns before
 * the next event, so someone who starts following in a page hears about the page's later events.
 */
import {
  type ChangeAction,
  type NotificationReason,
  type NotificationSettingType,
  settingFor,
} from "@ppm/shared";

export interface FanOutEvent {
  id: string;
  workspaceId: string;
  subjectType: "project" | "task";
  /** The task, for task events. */
  subjectId: string;
  action: ChangeAction | string;
  actorId: string;
  changes: Record<string, unknown>;
  at: number;
}

export interface FanOutContext {
  /** People following each task, as of this event. */
  followers: Map<string, Set<string>>;
  /** People who unfollowed each task; automatic following never brings them back. */
  unfollowed: Map<string, Set<string>>;
  /**
   * Whether the person may be notified in the workspace: a member, not deactivated, and (given
   * the change's time) a member already when it happened.
   */
  canNotify(userId: string, workspaceId: string, at?: number): boolean;
  /** Update types each person turned off. */
  disabled: Map<string, ReadonlySet<NotificationSettingType>>;
}

export interface Delivery {
  userId: string;
  taskId: string;
  workspaceId: string;
  eventId: string;
  reason: NotificationReason;
  at: number;
}

export interface FanOutResult {
  /** Automatic follows to record (insert-or-ignore). */
  follows: { taskId: string; userId: string; workspaceId: string }[];
  deliveries: Delivery[];
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** Update reasons an event gives followers; empty when followers aren't told (FR-006, FR-007). */
function updateReasons(event: FanOutEvent): NotificationReason[] {
  const c = event.changes;
  switch (event.action) {
    case "comment.created":
      return ["comment"];
    case "task.moved":
      // A reorder inside one column isn't a status change (feature 004 research R9), and a move
      // made by a workflow change notifies nobody (feature 009 research R5).
      if (c.reason !== undefined) return [];
      return c.fromColumnId !== undefined && c.fromColumnId === c.columnId ? [] : ["status"];
    case "task.updated": {
      const out: NotificationReason[] = [];
      if ("priority" in c) out.push("priority");
      if ("dueDate" in c) out.push("due_date");
      return out;
    }
    case "task.archived":
      return ["archived"];
    case "task.restored":
      return ["restored"];
    default:
      return [];
  }
}

/** Direct reasons per person (FR-004, FR-005), and who starts following (FR-001). */
function directAndFollows(event: FanOutEvent): {
  direct: Map<string, NotificationReason[]>;
  follow: string[];
} {
  const c = event.changes;
  const direct = new Map<string, NotificationReason[]>();
  const add = (userId: string, reason: NotificationReason) => {
    direct.set(userId, [...(direct.get(userId) ?? []), reason]);
  };
  const follow: string[] = [];
  switch (event.action) {
    case "task.created":
      follow.push(event.actorId, ...ids(c.assigneeIds));
      for (const u of ids(c.assigneeIds)) add(u, "assigned");
      break;
    case "task.assignees_changed":
      follow.push(...ids(c.added));
      for (const u of ids(c.added)) add(u, "assigned");
      for (const u of ids(c.removed)) add(u, "unassigned");
      break;
    case "comment.created": {
      follow.push(event.actorId, ...ids(c.mentionIds));
      const mentioned = ids(c.mentionIds);
      for (const u of mentioned) add(u, "mention");
      // Feature 008 research R7: a reply tells the thread's author directly, even after they
      // unfollowed the task; a mention in the same reply already tells them.
      if (typeof c.parentAuthorId === "string" && !mentioned.includes(c.parentAuthorId)) {
        add(c.parentAuthorId, "reply");
      }
      break;
    }
    case "comment.edited":
      follow.push(...ids(c.addedMentionIds));
      for (const u of ids(c.addedMentionIds)) add(u, "mention");
      break;
  }
  return { direct, follow };
}

export function fanOut(event: FanOutEvent, ctx: FanOutContext): FanOutResult {
  if (event.subjectType !== "task") return { follows: [], deliveries: [] };
  const taskId = event.subjectId;
  const ws = event.workspaceId;
  const { direct, follow } = directAndFollows(event);

  const unfollowed = ctx.unfollowed.get(taskId) ?? new Set<string>();
  const following = ctx.followers.get(taskId) ?? new Set<string>();
  const follows = [...new Set(follow)]
    .filter((u) => !unfollowed.has(u) && !following.has(u) && ctx.canNotify(u, ws))
    .map((userId) => ({ taskId, userId, workspaceId: ws }));

  const deliveries: Delivery[] = [];
  const deliver = (userId: string, reason: NotificationReason) => {
    deliveries.push({ userId, taskId, workspaceId: ws, eventId: event.id, reason, at: event.at });
  };
  const eligible = (u: string) => u !== event.actorId && ctx.canNotify(u, ws, event.at);

  for (const [userId, reasons] of direct) {
    if (!eligible(userId)) continue;
    for (const reason of new Set(reasons)) deliver(userId, reason);
  }
  const updates = updateReasons(event);
  if (updates.length > 0) {
    for (const userId of following) {
      // Someone told directly about this event isn't told again as a follower (FR-009).
      if (direct.has(userId) || !eligible(userId)) continue;
      const off = ctx.disabled.get(userId);
      for (const reason of updates) {
        const type = settingFor(reason);
        if (type && off?.has(type)) continue;
        deliver(userId, reason);
      }
    }
  }
  return { follows, deliveries };
}

/** Everyone an event could concern, so the drain can load their memberships and settings. */
export function candidates(event: FanOutEvent): string[] {
  const c = event.changes;
  return [
    event.actorId,
    ...ids(c.assigneeIds),
    ...ids(c.added),
    ...ids(c.removed),
    ...ids(c.mentionIds),
    ...ids(c.addedMentionIds),
    ...ids([c.parentAuthorId]),
  ];
}
