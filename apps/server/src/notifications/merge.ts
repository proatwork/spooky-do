/**
 * Burst merging (feature 006 research R5, spec FR-011–FR-013). Pure: given a page's deliveries in
 * event order and the recipients' open notifications, decides which notification each delivery
 * joins. The repository turns the plan into guarded statements.
 */
import {
  kindOf,
  MERGE_MAX_MS,
  MERGE_QUIET_MS,
  type NotificationKind,
  type NotificationReason,
} from "@ppm/shared";
import type { Delivery } from "./fan-out";

/** A notification that was never read and may still take events. */
export interface OpenNotification {
  id: string;
  userId: string;
  taskId: string;
  kind: NotificationKind;
  firstEventAt: number;
  lastEventAt: number;
}

export interface NewNotification {
  id: string;
  userId: string;
  workspaceId: string;
  taskId: string;
  kind: NotificationKind;
  firstEventAt: number;
  lastEventAt: number;
  eventCount: number;
  /** Guards the insert: only the drain that claimed this event writes it (research R2). */
  firstEventId: string;
}

/**
 * Events added to a notification that already existed. If the person read it between the drain's
 * read and its write, the same events go to `fallbackId` instead, a new notification.
 */
export interface ExtendedNotification {
  id: string;
  fallbackId: string;
  userId: string;
  workspaceId: string;
  taskId: string;
  kind: NotificationKind;
  firstAddedAt: number;
  lastEventAt: number;
  addCount: number;
  firstEventId: string;
}

export interface NotificationEventRow {
  targetId: string;
  fallbackId: string | null;
  eventId: string;
  reason: NotificationReason;
  at: number;
}

export interface MergePlan {
  created: NewNotification[];
  extended: ExtendedNotification[];
  events: NotificationEventRow[];
}

const keyOf = (userId: string, taskId: string, kind: NotificationKind) =>
  `${userId}|${taskId}|${kind}`;

/** Whether an event at `at` may join a notification spanning `first`–`last` (FR-012). */
export function joins(first: number, last: number, at: number): boolean {
  return at - last < MERGE_QUIET_MS && at - first < MERGE_MAX_MS;
}

export function planMerge(
  deliveries: readonly Delivery[],
  open: readonly OpenNotification[],
  newId: () => string,
): MergePlan {
  type Group =
    | { isNew: true; row: NewNotification }
    | { isNew: false; row: ExtendedNotification | null; base: OpenNotification };
  const groups = new Map<string, Group>();
  for (const n of [...open].sort((a, b) => a.lastEventAt - b.lastEventAt)) {
    groups.set(keyOf(n.userId, n.taskId, n.kind), { isNew: false, row: null, base: n });
  }
  const created: NewNotification[] = [];
  const extended: ExtendedNotification[] = [];
  const events: NotificationEventRow[] = [];

  for (const d of deliveries) {
    const kind = kindOf(d.reason);
    const key = keyOf(d.userId, d.taskId, kind);
    const g = groups.get(key);
    if (g?.isNew && joins(g.row.firstEventAt, g.row.lastEventAt, d.at)) {
      g.row.lastEventAt = Math.max(g.row.lastEventAt, d.at);
      g.row.eventCount++;
      events.push({
        targetId: g.row.id,
        fallbackId: null,
        eventId: d.eventId,
        reason: d.reason,
        at: d.at,
      });
      continue;
    }
    if (g && !g.isNew) {
      const last = Math.max(g.base.lastEventAt, g.row?.lastEventAt ?? 0);
      if (joins(g.base.firstEventAt, last, d.at)) {
        let row = g.row;
        if (!row) {
          row = {
            id: g.base.id,
            fallbackId: newId(),
            userId: d.userId,
            workspaceId: d.workspaceId,
            taskId: d.taskId,
            kind,
            firstAddedAt: d.at,
            lastEventAt: d.at,
            addCount: 0,
            firstEventId: d.eventId,
          };
          g.row = row;
          extended.push(row);
        }
        row.lastEventAt = Math.max(row.lastEventAt, d.at);
        row.addCount++;
        events.push({
          targetId: row.id,
          fallbackId: row.fallbackId,
          eventId: d.eventId,
          reason: d.reason,
          at: d.at,
        });
        continue;
      }
    }
    const row: NewNotification = {
      id: newId(),
      userId: d.userId,
      workspaceId: d.workspaceId,
      taskId: d.taskId,
      kind,
      firstEventAt: d.at,
      lastEventAt: d.at,
      eventCount: 1,
      firstEventId: d.eventId,
    };
    created.push(row);
    groups.set(key, { isNew: true, row });
    events.push({
      targetId: row.id,
      fallbackId: null,
      eventId: d.eventId,
      reason: d.reason,
      at: d.at,
    });
  }
  return { created, extended, events };
}
