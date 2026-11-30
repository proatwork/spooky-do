/**
 * The notifications subscriber of the outbox drain (feature 006 research R2, R4, R5): loads what
 * the fan-out needs for one page of events, runs it, plans merges, and returns guarded statements
 * that commit with the page's claim. Every effect is guarded by its event's claim, so a page
 * another drain claimed first writes nothing.
 */
import type { NotificationKind, NotificationSettingType } from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { newId } from "../lib/ids";
import {
  candidates,
  type Delivery,
  type FanOutContext,
  type FanOutEvent,
  fanOut,
} from "../notifications/fan-out";
import { type OpenNotification, planMerge } from "../notifications/merge";
import { clock } from "../ports/clock";
import { raw } from "./change-events";
import type { Db } from "./db";
import { visible } from "./notifications";

/** `exists` guard for the effects of the event whose ID the SQL expression yields (research R2). */
export type ClaimGuard = (eventIdExpr: RawBuilder<unknown>) => RawBuilder<unknown>;

export interface DeliveryPlan {
  statements: Compilable[];
  /** People whose unread count may have changed. */
  recipients: string[];
  /** People whose My tasks may have changed, per workspace (research R8). */
  myTasks: { userId: string; workspaceId: string }[];
}

/** Actions that can change someone's My tasks (contracts/live-channel.md `MY_TASKS_CHANGED`). */
const MY_TASKS_ACTIONS = new Set([
  "task.created",
  "task.moved",
  "task.assignees_changed",
  "task.updated",
  "task.archived",
  "task.restored",
]);

const json = (value: unknown) => JSON.stringify(value);

/**
 * Rows per JSON parameter. D1 caps a bound value at 2 MB; a planned row is under 500 bytes, so 500
 * rows stay far below it however many followers a page reaches. Chunks share the page's batch, so
 * the claim still makes the page all or nothing.
 */
export const ROWS_PER_STATEMENT = 500;

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    out.push(rows.slice(i, i + ROWS_PER_STATEMENT));
  }
  return out;
}

async function loadContext(
  db: Db,
  events: readonly FanOutEvent[],
): Promise<{ ctx: FanOutContext; assignees: Map<string, string[]> }> {
  const taskIds = [
    ...new Set(events.filter((e) => e.subjectType === "task").map((e) => e.subjectId)),
  ];
  const workspaceIds = [...new Set(events.map((e) => e.workspaceId))];

  const [follows, assigneeRows] = await Promise.all([
    db.k
      .selectFrom("task_follow")
      .select(["task_id", "user_id", "state"])
      .where("task_id", "in", sql<string>`(select value from json_each(${json(taskIds)}))`)
      .execute(),
    db.k
      .selectFrom("task_assignee")
      .select(["task_id", "user_id"])
      .where("task_id", "in", sql<string>`(select value from json_each(${json(taskIds)}))`)
      .execute(),
  ]);

  const followers = new Map<string, Set<string>>();
  const unfollowed = new Map<string, Set<string>>();
  const people = new Set<string>();
  for (const f of follows) {
    const map = f.state === "following" ? followers : unfollowed;
    map.set(f.task_id, (map.get(f.task_id) ?? new Set()).add(f.user_id));
    people.add(f.user_id);
  }
  const assignees = new Map<string, string[]>();
  for (const a of assigneeRows) {
    assignees.set(a.task_id, [...(assignees.get(a.task_id) ?? []), a.user_id]);
    people.add(a.user_id);
  }
  for (const e of events) for (const u of candidates(e)) people.add(u);

  const peopleJson = json([...people]);
  const [members, settings] = await Promise.all([
    db.k
      .selectFrom("member as m")
      .innerJoin("user as u", "u.id", "m.userId")
      .select(["m.organizationId as workspace_id", "m.userId as user_id", "m.createdAt as joined"])
      .where("u.banned", "=", 0)
      // Feature 011 research R3: plugins' robot members neither follow nor get notified.
      .where("u.robot", "=", 0)
      .where("m.userId", "in", sql<string>`(select value from json_each(${peopleJson}))`)
      .where(
        "m.organizationId",
        "in",
        sql<string>`(select value from json_each(${json(workspaceIds)}))`,
      )
      .execute(),
    db.k
      .selectFrom("notification_setting")
      .select(["user_id", "type"])
      .where("user_id", "in", sql<string>`(select value from json_each(${peopleJson}))`)
      .execute(),
  ]);
  // When each person joined each workspace: nobody hears about changes from before they (re)joined.
  const joined = new Map(
    members.map((m) => [`${m.workspace_id}|${m.user_id}`, Date.parse(m.joined)] as const),
  );
  const disabled = new Map<string, Set<NotificationSettingType>>();
  for (const s of settings)
    disabled.set(s.user_id, (disabled.get(s.user_id) ?? new Set()).add(s.type));

  return {
    ctx: {
      followers,
      unfollowed,
      disabled,
      canNotify: (userId, workspaceId, at) => {
        const since = joined.get(`${workspaceId}|${userId}`);
        return since !== undefined && (at === undefined || at >= since);
      },
    },
    assignees,
  };
}

async function loadOpen(db: Db, deliveries: readonly Delivery[]): Promise<OpenNotification[]> {
  if (deliveries.length === 0) return [];
  const users = json([...new Set(deliveries.map((d) => d.userId))]);
  const tasks = json([...new Set(deliveries.map((d) => d.taskId))]);
  const rows = await db.k
    .selectFrom("notification")
    .select(["id", "user_id", "task_id", "kind", "first_event_at", "last_event_at"])
    .where("ever_read", "=", 0)
    // Never merge into one hidden by the membership filter, e.g. from before a rejoin (R6).
    .where(visible("notification"))
    .where("user_id", "in", sql<string>`(select value from json_each(${users}))`)
    .where("task_id", "in", sql<string>`(select value from json_each(${tasks}))`)
    // Only the latest per person, task and kind can take events; older ones are closed.
    .where(
      "last_event_at",
      "=",
      sql<number>`(select max(n2.last_event_at) from notification n2
        where n2.user_id = notification.user_id and n2.task_id = notification.task_id
          and n2.kind = notification.kind)`,
    )
    .execute();
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    taskId: r.task_id,
    kind: r.kind as NotificationKind,
    firstEventAt: r.first_event_at,
    lastEventAt: r.last_event_at,
  }));
}

/** Plans the notifications and follows for a page of events (research R4, R5). */
export async function planDeliveries(
  db: Db,
  events: readonly FanOutEvent[],
  claimSql: ClaimGuard,
): Promise<DeliveryPlan> {
  const { ctx, assignees } = await loadContext(db, events);
  const follows: {
    taskId: string;
    userId: string;
    workspaceId: string;
    eventId: string;
    at: number;
  }[] = [];
  const deliveries: Delivery[] = [];
  const myTasks = new Map<string, { userId: string; workspaceId: string }>();

  for (const event of events) {
    const result = fanOut(event, ctx);
    for (const f of result.follows) {
      follows.push({ ...f, eventId: event.id, at: event.at });
      ctx.followers.set(f.taskId, (ctx.followers.get(f.taskId) ?? new Set()).add(f.userId));
    }
    deliveries.push(...result.deliveries);
    if (event.subjectType === "task" && MY_TASKS_ACTIONS.has(event.action)) {
      const c = event.changes;
      const removed = Array.isArray(c.removed) ? (c.removed as string[]) : [];
      for (const u of [...(assignees.get(event.subjectId) ?? []), ...removed]) {
        if (ctx.canNotify(u, event.workspaceId)) {
          myTasks.set(`${event.workspaceId}|${u}`, { userId: u, workspaceId: event.workspaceId });
        }
      }
    }
  }

  const plan = planMerge(deliveries, await loadOpen(db, deliveries), newId);
  // When the notification was written, not when its change happened: the membership filter
  // compares it with when the person joined (research R6).
  const now = clock().now();
  const statements: Compilable[] = [];

  for (const rows of chunks(follows)) {
    statements.push(
      raw(
        db,
        sql`insert into task_follow (task_id, user_id, workspace_id, state, created_at, updated_at)
          select json_extract(j.value, '$.taskId'), json_extract(j.value, '$.userId'),
            json_extract(j.value, '$.workspaceId'), 'following', json_extract(j.value, '$.at'),
            json_extract(j.value, '$.at')
          from json_each(${json(rows)}) j
          where ${claimSql(sql`json_extract(j.value, '$.eventId')`)}
          on conflict (task_id, user_id) do nothing`,
      ),
    );
  }
  for (const chunk of chunks(plan.extended)) {
    const rows = json(chunk);
    // Read in between: the events start a new notification instead (research R5).
    statements.push(
      raw(
        db,
        sql`insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at,
            last_event_at, event_count, created_at)
          select json_extract(j.value, '$.fallbackId'), json_extract(j.value, '$.userId'),
            json_extract(j.value, '$.workspaceId'), json_extract(j.value, '$.taskId'),
            json_extract(j.value, '$.kind'), json_extract(j.value, '$.firstAddedAt'),
            json_extract(j.value, '$.lastEventAt'), json_extract(j.value, '$.addCount'), ${now}
          from json_each(${rows}) j
          where ${claimSql(sql`json_extract(j.value, '$.firstEventId')`)}
            and not exists (select 1 from notification n where n.id = json_extract(j.value, '$.id')
              and n.ever_read = 0)`,
      ),
      raw(
        db,
        sql`update notification set
            last_event_at = max(last_event_at, json_extract(j.value, '$.lastEventAt')),
            event_count = event_count + json_extract(j.value, '$.addCount')
          from json_each(${rows}) j
          where notification.id = json_extract(j.value, '$.id') and notification.ever_read = 0
            and ${claimSql(sql`json_extract(j.value, '$.firstEventId')`)}`,
      ),
    );
  }
  for (const rows of chunks(plan.created)) {
    statements.push(
      raw(
        db,
        sql`insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at,
            last_event_at, event_count, created_at)
          select json_extract(j.value, '$.id'), json_extract(j.value, '$.userId'),
            json_extract(j.value, '$.workspaceId'), json_extract(j.value, '$.taskId'),
            json_extract(j.value, '$.kind'), json_extract(j.value, '$.firstEventAt'),
            json_extract(j.value, '$.lastEventAt'), json_extract(j.value, '$.eventCount'), ${now}
          from json_each(${json(rows)}) j
          where ${claimSql(sql`json_extract(j.value, '$.firstEventId')`)}`,
      ),
    );
  }
  for (const rows of chunks(plan.events)) {
    statements.push(
      raw(
        db,
        sql`insert or ignore into notification_event (notification_id, change_event_id, reason, at)
          select coalesce(
              (select n.id from notification n where n.id = json_extract(j.value, '$.fallbackId')),
              json_extract(j.value, '$.targetId')),
            json_extract(j.value, '$.eventId'), json_extract(j.value, '$.reason'),
            json_extract(j.value, '$.at')
          from json_each(${json(rows)}) j
          where ${claimSql(sql`json_extract(j.value, '$.eventId')`)}
            and exists (select 1 from notification n where n.id in (
              json_extract(j.value, '$.targetId'), json_extract(j.value, '$.fallbackId')))`,
      ),
    );
  }
  return {
    statements,
    recipients: [...new Set(deliveries.map((d) => d.userId))],
    myTasks: [...myTasks.values()],
  };
}
