/**
 * The outbox drain (feature 006 research R1, R2): reads undelivered change events oldest first,
 * runs the in-core subscribers on them, and commits their effects in the same batch as the claim
 * that marks the events delivered. Exactly once under at-least-once Queue delivery, concurrent
 * drains and the cron sweep: every effect is guarded by its event's `claim_id`.
 */
import { type RawBuilder, sql } from "kysely";
import { newId } from "../lib/ids";
import type { FanOutEvent } from "../notifications/fan-out";
import { clock } from "../ports/clock";
import { raw } from "./change-events";
import { getDb } from "./db";
import { planDeliveries } from "./notification-delivery";

/** Events per page (research R1). */
export const DRAIN_PAGE_SIZE = 100;

export interface DrainPageResult {
  /** Events this drain claimed; 0 when the outbox was empty or another drain got there first. */
  claimed: number;
  /** Whether a full page was read, so more may be waiting. */
  more: boolean;
  recipients: string[];
  myTasks: { userId: string; workspaceId: string }[];
}

interface EventRow {
  id: string;
  workspace_id: string;
  subject_type: "project" | "task";
  subject_id: string;
  action: string;
  actor_id: string;
  changes: string;
  created_at: number;
}

export async function drainPage(
  d1: D1Database,
  limit: number = DRAIN_PAGE_SIZE,
): Promise<DrainPageResult> {
  const db = getDb(d1);
  const rows = (await db.k
    .selectFrom("change_event")
    .select([
      "id",
      "workspace_id",
      "subject_type",
      "subject_id",
      "action",
      "actor_id",
      "changes",
      "created_at",
    ])
    .where("delivered_at", "is", null)
    .orderBy("created_at")
    .orderBy("id")
    .limit(limit)
    .execute()) as EventRow[];
  const empty = { claimed: 0, more: false, recipients: [], myTasks: [] };
  if (rows.length === 0) return empty;

  const events: FanOutEvent[] = rows.map((r) => ({
    id: r.id,
    workspaceId: r.workspace_id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    action: r.action,
    actorId: r.actor_id,
    changes: JSON.parse(r.changes) as Record<string, unknown>,
    at: r.created_at,
  }));
  const claimId = newId();
  const guard = (eventIdExpr: RawBuilder<unknown>) =>
    sql`exists (select 1 from change_event ce where ce.id = ${eventIdExpr}
      and ce.claim_id = ${claimId})`;
  const plan = await planDeliveries(db, events, guard);
  const ids = JSON.stringify(rows.map((r) => r.id));
  const results = await db.batch([
    raw(
      db,
      // All or nothing: if another drain claimed any event of this page, this one claims none
      // and the next page is read with fresh context. Two drains can then never plan merges for
      // the same recipient from the same stale view (research R2, R5).
      sql`update change_event set delivered_at = ${clock().now()}, claim_id = ${claimId}
        where id in (select value from json_each(${ids})) and delivered_at is null
          and (select count(*) from change_event where id in (select value from json_each(${ids}))
            and delivered_at is null) = ${rows.length}`,
    ),
    ...plan.statements,
  ]);
  const claimed = results[0]?.changes ?? 0;
  return {
    claimed,
    more: rows.length === limit,
    recipients: claimed > 0 ? plan.recipients : [],
    myTasks: claimed > 0 ? plan.myTasks : [],
  };
}

/** Whether an event has waited longer than `ageMs` (the cron sweep, research R1). */
export async function hasStaleUndelivered(d1: D1Database, ageMs: number): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("change_event")
    .select("id")
    .where("delivered_at", "is", null)
    .where("created_at", "<", clock().now() - ageMs)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
