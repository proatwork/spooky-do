/**
 * The outbox drain (feature 006 research R1, R2): reads undelivered change events oldest first,
 * runs the in-core subscribers on them, and commits their effects in the same batch as the claim
 * that marks the events delivered. Exactly once under at-least-once Queue delivery, concurrent
 * drains and the cron sweep: every effect is guarded by its event's `claim_id`.
 */
import type { RecordedChange, StatusCategory } from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { newId } from "../lib/ids";
import type { FanOutEvent } from "../notifications/fan-out";
import { clock } from "../ports/clock";
import { raw } from "./change-events";
import { type Db, getDb } from "./db";
import { planDeliveries } from "./notification-delivery";
import { type DeliveryCandidate, fanOutStatements } from "./plugin-deliveries";

/** Events per page (research R1). */
export const DRAIN_PAGE_SIZE = 100;

export interface DrainPageResult {
  /** Events this drain claimed; 0 when the outbox was empty or another drain got there first. */
  claimed: number;
  /** Whether a full page was read, so more may be waiting. */
  more: boolean;
  recipients: string[];
  myTasks: { userId: string; workspaceId: string }[];
  /** Feature 011: plugin deliveries this page created, so the caller knows to wake the worker. */
  pluginDeliveries: number;
}

interface EventRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  sequence: number;
  via: "app" | "api" | "mcp" | "plugin";
  subject_type: "project" | "task";
  subject_id: string;
  action: string;
  actor_id: string;
  changes: string;
  created_at: number;
}

/**
 * Feature 011 research R7: turns a page of recorded changes into plugin delivery candidates.
 * Given by the caller, so the outbox doesn't depend on the plugin registry.
 */
export type PluginFanOut = (
  changes: readonly RecordedChange[],
  categoryOf: (columnId: string) => StatusCategory | null,
) => DeliveryCandidate[];

/** Column categories, for moves recorded before 011 put them in the change. One query. */
async function columnCategories(
  db: Db,
  columnIds: readonly string[],
): Promise<Map<string, StatusCategory>> {
  if (columnIds.length === 0) return new Map();
  const rows = await db.k
    .selectFrom("workflow_column")
    .select(["id", "category"])
    .where("id", "in", [...new Set(columnIds)])
    .execute();
  return new Map(rows.map((r) => [r.id, r.category]));
}

/**
 * Feature 011: each subject's API handle, the task number or the project key (events carry it as
 * `subject.ref`). One query.
 */
async function subjectRefs(db: Db, rows: readonly EventRow[]): Promise<Map<string, string>> {
  const tasks = [
    ...new Set(rows.filter((r) => r.subject_type === "task").map((r) => r.subject_id)),
  ];
  const projects = [
    ...new Set(rows.filter((r) => r.subject_type === "project").map((r) => r.subject_id)),
  ];
  const result = await db.k.executeQuery(
    sql<{ id: string; ref: string }>`
      select t.id, p.key || '-' || t.number as ref from task t join project p on p.id = t.project_id
        where t.id in (select value from json_each(${JSON.stringify(tasks)}))
      union all
      select p.id, p.key from project p
        where p.id in (select value from json_each(${JSON.stringify(projects)}))`.compile(db.k),
  );
  return new Map(result.rows.map((r) => [r.id, r.ref]));
}

/** Column IDs of moves whose change doesn't carry their categories. */
function uncategorisedColumns(changes: readonly RecordedChange[]): string[] {
  return changes.flatMap((c) => {
    if (c.action !== "task.moved" || (c.changes.category && c.changes.fromCategory)) return [];
    return [c.changes.columnId, c.changes.fromColumnId].filter(
      (id): id is string => typeof id === "string",
    );
  });
}

export async function drainPage(
  d1: D1Database,
  limit: number = DRAIN_PAGE_SIZE,
  pluginFanOut?: PluginFanOut,
): Promise<DrainPageResult> {
  const db = getDb(d1);
  const rows = (await db.k
    .selectFrom("change_event")
    .select([
      "id",
      "workspace_id",
      "project_id",
      "sequence",
      "via",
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
  const empty = { claimed: 0, more: false, recipients: [], myTasks: [], pluginDeliveries: 0 };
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
  let pluginStatements: Compilable[] = [];
  if (pluginFanOut) {
    const refs = await subjectRefs(db, rows);
    const changes: RecordedChange[] = rows.map((r) => ({
      id: r.id,
      action: r.action,
      changes: JSON.parse(r.changes) as Record<string, unknown>,
      sequence: r.sequence,
      workspaceId: r.workspace_id,
      projectId: r.project_id,
      subjectType: r.subject_type,
      subjectId: r.subject_id,
      subjectRef: refs.get(r.subject_id) ?? null,
      actorId: r.actor_id,
      via: r.via,
      createdAt: r.created_at,
    }));
    const missing = uncategorisedColumns(changes);
    const categories = missing.length > 0 ? await columnCategories(db, missing) : new Map();
    const candidates = pluginFanOut(changes, (id) => categories.get(id) ?? null);
    pluginStatements = fanOutStatements(db, candidates, claimId);
  }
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
    ...pluginStatements,
  ]);
  const claimed = results[0]?.changes ?? 0;
  const pluginDeliveries = results
    .slice(results.length - pluginStatements.length)
    .reduce((n, r) => n + r.changes, 0);
  return {
    claimed,
    more: rows.length === limit,
    recipients: claimed > 0 ? plan.recipients : [],
    myTasks: claimed > 0 ? plan.myTasks : [],
    pluginDeliveries: pluginStatements.length > 0 ? pluginDeliveries : 0,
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
