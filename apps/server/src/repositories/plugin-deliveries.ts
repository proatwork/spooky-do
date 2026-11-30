/**
 * Plugin deliveries and scheduled runs (feature 011 research R7, R8; data-model.md
 * `plugin_delivery`, `plugin_run`). Deliveries are rows: the outbox drain inserts them in its own
 * batch, the `ppm-plugins` worker claims due ones, and retries, the log and replay all read the
 * same rows. Queue messages are only wake-ups.
 */
import {
  PLUGIN_AUTO_DISABLE_AFTER,
  PLUGIN_CALLS_IN_FLIGHT,
  PLUGIN_DELIVERY_CLAIM,
  PLUGIN_DELIVERY_RETENTION_MS,
  PLUGIN_MAX_TIMEOUT_MS,
  PLUGIN_REPLAY_BATCH,
  PLUGIN_RETRY_DELAYS_S,
} from "@ppm/shared";
import { type Compilable, sql } from "kysely";
import { clock } from "../ports/clock";
import { type AuditCursor, auditWhenChanged, encodeAuditCursor } from "./audit";
import { raw } from "./change-events";
import { type Db, getDb } from "./db";
import { RETENTION_CHUNK, RETENTION_MAX_CHUNKS } from "./notifications";
import { DISABLED_ANSWER } from "./plugins";
import type { WorkspaceScope } from "./scope";

/** One catalog event for one subscribed plugin, before installations are joined in. */
export interface DeliveryCandidate {
  changeEventId: string;
  workspaceId: string;
  pluginId: string;
  event: string;
  version: number;
  key: string;
  subjectId: string;
  sequence: number;
  /** The change's project; null for events not tied to one (012 R3). */
  projectId: string | null;
  /** From the plugin's retry policy (012 R4). */
  maxAttempts: number;
  /** The event as sent, JSON. */
  payload: string;
}

/** Candidates per insert statement, so the JSON parameter stays far below D1's limits. */
export const FAN_OUT_CHUNK_BYTES = 256 * 1024;
/**
 * A claimed delivery isn't due again before the longest call could have ended. A claim takes at
 * most PLUGIN_CALLS_IN_FLIGHT rows per installation, all called at once, so one round lasts at most
 * one timeout; the lease doubles that.
 */
export const DELIVERY_LEASE_MS = PLUGIN_MAX_TIMEOUT_MS * 2;
/** Due rows looked at per claim, so the per-installation cap still fills a claim. */
const CLAIM_CANDIDATES_FACTOR = 10;
/** Log page size (contracts "Workspace admins"). */
export const PLUGIN_DELIVERY_PAGE_SIZE = 50;
/** What the log says when a delivery's last attempt never recorded an answer. */
export const NO_ANSWER = "No answer was recorded for the last attempt.";

function chunks(candidates: readonly DeliveryCandidate[]): string[] {
  const out: string[] = [];
  let current: DeliveryCandidate[] = [];
  let size = 0;
  for (const c of candidates) {
    const n = c.payload.length + 256;
    if (current.length > 0 && size + n > FAN_OUT_CHUNK_BYTES) {
      out.push(JSON.stringify(current));
      current = [];
      size = 0;
    }
    current.push(c);
    size += n;
  }
  if (current.length > 0) out.push(JSON.stringify(current));
  return out;
}

/**
 * The drain's fan-out (research R7): one `insert … select` per chunk, joining every live,
 * enabled installation of the subscribed plugin in the change's workspace (archived ones too:
 * their deliveries wait for a restore) whose event and project selections take it (012 R3).
 * Events without a project reach whole-workspace installations only. Guarded by the
 * drain's claim, so they commit only with it; a repeat is ignored by the idempotency key.
 */
export function fanOutStatements(
  db: Db,
  candidates: readonly DeliveryCandidate[],
  claimId: string,
): Compilable[] {
  const now = clock().now();
  const field = (name: keyof DeliveryCandidate) => sql.raw(`json_extract(j.value, '$.${name}')`);
  return chunks(candidates).map((json) =>
    raw(
      db,
      sql`insert into plugin_delivery (id, installation_id, change_event_id, event, event_version,
          idempotency_key, subject_id, sequence, payload, status, attempts, max_attempts,
          next_attempt_at, created_at, updated_at)
        select lower(hex(randomblob(16))), i.id, ${field("changeEventId")}, ${field("event")},
          ${field("version")}, ${field("key")}, ${field("subjectId")}, ${field("sequence")},
          ${field("payload")}, 'pending', 0, ${field("maxAttempts")}, ${now}, ${now}, ${now}
        from json_each(${json}) j
        join plugin_installation i on i.workspace_id = ${field("workspaceId")}
          and i.plugin_id = ${field("pluginId")} and i.uninstalled_at is null
          and i.disabled_at is null
          and (i.events is null
            or exists (select 1 from json_each(i.events) e where e.value = ${field("event")}))
          and (i.project_ids is null
            or exists (select 1 from json_each(i.project_ids) p
              where p.value = ${field("projectId")}))
        where exists (select 1 from change_event ce where ce.id = ${field("changeEventId")}
          and ce.claim_id = ${claimId})
        on conflict (installation_id, idempotency_key) do nothing`,
    ),
  );
}

export interface ClaimedDelivery {
  id: string;
  installationId: string;
  event: string;
  payload: string;
  attempts: number;
  maxAttempts: number;
  test: boolean;
}

/**
 * Claims up to `limit` due deliveries (research R7). The attempt is counted and the row leased
 * when it's claimed, so a worker that dies mid-call can't retry it forever. Rows whose last
 * attempt never answered are failed first. One query.
 */
export async function claimDueDeliveries(
  d1: D1Database,
  now: number,
  limit = PLUGIN_DELIVERY_CLAIM,
): Promise<ClaimedDelivery[]> {
  const db = getDb(d1);
  const [, claimed] = await db.batch([
    db.k
      .updateTable("plugin_delivery")
      .set({ status: "failed", last_status: null, last_answer: NO_ANSWER, updated_at: now })
      .where("status", "=", "pending")
      .where((eb) => eb("attempts", ">=", eb.ref("max_attempts")))
      .where("next_attempt_at", "<=", now),
    raw(
      db,
      sql`update plugin_delivery set attempts = attempts + 1,
          next_attempt_at = ${now + DELIVERY_LEASE_MS}, updated_at = ${now}
        where id in (select id from (
            select d.id, d.next_attempt_at, row_number() over (
              partition by d.installation_id order by d.next_attempt_at, d.id) as lane
            -- Archived workspaces are filtered before the limit, so their waiting rows can't
            -- crowd out everyone else's.
            from (select p.id, p.installation_id, p.next_attempt_at from plugin_delivery p
              join plugin_installation i on i.id = p.installation_id
              join organization o on o.id = i.workspace_id and o.archivedAt is null
              where p.status = 'pending' and p.next_attempt_at <= ${now}
                and p.attempts < p.max_attempts
              order by p.next_attempt_at limit ${limit * CLAIM_CANDIDATES_FACTOR}) d)
          where lane <= ${PLUGIN_CALLS_IN_FLIGHT}
          order by next_attempt_at limit ${limit})
        returning id, installation_id, event, payload, attempts, max_attempts, test`,
    ),
  ]);
  return (claimed?.rows ?? []).map((r) => ({
    id: r.id as string,
    installationId: r.installation_id as string,
    event: r.event as string,
    payload: r.payload as string,
    attempts: r.attempts as number,
    maxAttempts: r.max_attempts as number,
    test: r.test === 1,
  }));
}

export interface DeliveryTarget {
  id: string;
  pluginId: string;
  workspaceId: string;
  robotUserId: string;
  scopesVersion: number;
  settings: string;
  baseUrl: string;
  live: boolean;
  disabled: boolean;
  workspaceArchived: boolean;
}

/** The installations claimed deliveries or runs go to. One query. */
export async function deliveryTargets(
  d1: D1Database,
  installationIds: readonly string[],
): Promise<Map<string, DeliveryTarget>> {
  if (installationIds.length === 0) return new Map();
  const rows = await getDb(d1)
    .k.selectFrom("plugin_installation as i")
    .innerJoin("organization as o", "o.id", "i.workspace_id")
    .select([
      "i.id",
      "i.plugin_id",
      "i.workspace_id",
      "i.robot_user_id",
      "i.scopes_version",
      "i.settings",
      "i.base_url",
      "i.uninstalled_at",
      "i.disabled_at",
      "o.archivedAt",
    ])
    .where("i.id", "in", [...new Set(installationIds)])
    .execute();
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        pluginId: r.plugin_id,
        workspaceId: r.workspace_id,
        robotUserId: r.robot_user_id,
        scopesVersion: r.scopes_version,
        settings: r.settings,
        baseUrl: r.base_url,
        live: r.uninstalled_at === null,
        disabled: r.disabled_at !== null,
        workspaceArchived: r.archivedAt !== null,
      },
    ]),
  );
}

export interface DeliveryOutcome {
  id: string;
  installationId: string;
  /** The attempt number this outcome is for (the claimed `attempts`). */
  attempts: number;
  maxAttempts: number;
  /** Test deliveries never count toward auto-disable (012 FR-009). */
  test: boolean;
  ok: boolean;
  /** The plugin's HTTP status; null on a timeout or no answer. */
  status: number | null;
  answer: string | null;
  /** Fail now, without further retries (uninstalled, archived workspace). */
  final?: boolean;
  /** The core caused it (uninstalled, archived, unavailable, disabled): not the plugin's fault. */
  coreCaused?: boolean;
}

/**
 * When the next attempt after `attempts` failed ones is due, or null after the last one (011
 * FR-008, 012 FR-004: 1, 5, 15, 40 minutes, then 2, 6, 15 hours for extended retries).
 */
export function nextAttemptAt(attempts: number, maxAttempts: number, now: number): number | null {
  if (attempts >= maxAttempts) return null;
  const delay = PLUGIN_RETRY_DELAYS_S[attempts - 1] ?? PLUGIN_RETRY_DELAYS_S.at(-1) ?? 0;
  return now + delay * 1000;
}

/** An installation `recordOutcomes` disabled after repeated failures (012 FR-005). */
export interface AutoDisabled {
  id: string;
  workspaceId: string;
  pluginId: string;
  name: string | null;
  disabledAt: number;
}

/**
 * Records each attempt's outcome on its row (research R7), and keeps each installation's run of
 * failed deliveries (012 R5): a delivery that ends failed adds one, a delivered one resets it;
 * tests and failures the core caused don't count. Installations that reach
 * PLUGIN_AUTO_DISABLE_AFTER are disabled, their waiting deliveries failed, and returned. One
 * query.
 */
export async function recordOutcomes(
  d1: D1Database,
  outcomes: readonly DeliveryOutcome[],
  now: number,
): Promise<AutoDisabled[]> {
  if (outcomes.length === 0) return [];
  const db = getDb(d1);
  const statements: Compilable[] = [];
  const counted = new Set<string>();
  for (const o of outcomes) {
    const next = o.ok || o.final ? null : nextAttemptAt(o.attempts, o.maxAttempts, now);
    const status = o.ok ? "delivered" : next === null ? "failed" : "pending";
    statements.push(
      db.k
        .updateTable("plugin_delivery")
        .set({
          status,
          last_status: o.status,
          last_answer: o.answer,
          next_attempt_at: next ?? now,
          updated_at: now,
        })
        .where("id", "=", o.id)
        .where("attempts", "=", o.attempts)
        .where("status", "=", "pending"),
    );
    if (o.test || status === "pending" || (!o.ok && o.coreCaused)) continue;
    counted.add(o.installationId);
    // Only when the row update above took (`changes()`), so a stale outcome counts nothing.
    statements.push(
      raw(
        db,
        sql`update plugin_installation set consecutive_failures =
            ${o.ok ? sql`0` : sql`consecutive_failures + 1`}
          where id = ${o.installationId} and uninstalled_at is null and changes() > 0`,
      ),
    );
  }
  if (counted.size === 0) {
    await db.batch(statements);
    return [];
  }
  const ids = [...counted];
  const reached = sql`select id from plugin_installation where id in (${sql.join(ids)})
    and disabled_at is null and uninstalled_at is null
    and consecutive_failures >= ${PLUGIN_AUTO_DISABLE_AFTER}`;
  statements.push(
    raw(
      db,
      sql`update plugin_delivery set status = 'failed', last_answer = ${DISABLED_ANSWER},
          updated_at = ${now}
        where status = 'pending' and installation_id in (${reached})`,
    ),
    raw(
      db,
      sql`insert into audit_log_entry (id, at, actor_user_id, actor_snapshot, action, target_type,
          target_id, target_snapshot, workspace_id, details)
        select lower(hex(randomblob(16))), ${now}, null, '{}', 'plugin.disabled', 'plugin', i.id,
          json_object('pluginId', i.plugin_id, 'name', coalesce(i.name, i.plugin_id)),
          i.workspace_id, '{"reason":"failures"}'
        from plugin_installation i where i.id in (${reached})`,
    ),
    raw(
      db,
      sql`update plugin_installation set disabled_at = ${now}, disabled_reason = 'failures',
          updated_at = ${now}
        where id in (${reached})
        returning id, workspace_id, plugin_id, name, disabled_at`,
    ),
  );
  const results = await db.batch(statements);
  return (results.at(-1)?.rows ?? []).map((r) => ({
    id: r.id as string,
    workspaceId: r.workspace_id as string,
    pluginId: r.plugin_id as string,
    name: (r.name as string | null) ?? null,
    disabledAt: r.disabled_at as number,
  }));
}

/** Whether a delivery is due, for the minute cron's wake-up (research R7). One query. */
export async function hasDueDeliveries(d1: D1Database, now: number): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("plugin_delivery as d")
    .innerJoin("plugin_installation as i", "i.id", "d.installation_id")
    .innerJoin("organization as o", "o.id", "i.workspace_id")
    .select("d.id")
    .where("d.status", "=", "pending")
    .where("d.next_attempt_at", "<=", now)
    // Archived workspaces' deliveries wait for a restore (spec Edge Cases).
    .where("o.archivedAt", "is", null)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

export type DeliveryStatus = "pending" | "delivered" | "failed";

export interface DeliveryView {
  id: string;
  event: string;
  eventVersion: number;
  subjectId: string;
  idempotencyKey: string;
  status: DeliveryStatus;
  attempts: number;
  maxAttempts: number;
  test: boolean;
  nextAttemptAt: number | null;
  lastStatus: number | null;
  lastAnswer: string | null;
  createdAt: number;
  updatedAt: number;
}

/** The installation, only while it's live and in the workspace (constitution VI). */
function liveInstallationId(workspaceId: string, installationId: string) {
  return sql<string>`(select id from plugin_installation where workspace_id = ${workspaceId}
    and id = ${installationId} and uninstalled_at is null)`;
}

const DELIVERY_COLUMNS = [
  "id",
  "event",
  "event_version",
  "subject_id",
  "idempotency_key",
  "status",
  "attempts",
  "max_attempts",
  "test",
  "next_attempt_at",
  "last_status",
  "last_answer",
  "created_at",
  "updated_at",
] as const;

type DeliveryRow = {
  id: string;
  event: string;
  event_version: number;
  subject_id: string;
  idempotency_key: string;
  status: DeliveryStatus;
  attempts: number;
  max_attempts: number;
  test: number;
  next_attempt_at: number;
  last_status: number | null;
  last_answer: string | null;
  created_at: number;
  updated_at: number;
};

function toView(r: DeliveryRow): DeliveryView {
  return {
    id: r.id,
    event: r.event,
    eventVersion: r.event_version,
    subjectId: r.subject_id,
    idempotencyKey: r.idempotency_key,
    status: r.status,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    test: r.test === 1,
    nextAttemptAt: r.status === "pending" ? r.next_attempt_at : null,
    lastStatus: r.last_status,
    lastAnswer: r.last_answer,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** An installation's delivery log, newest first, 50 a page (FR-010). One query. */
export async function listPluginDeliveries(
  d1: D1Database,
  scope: WorkspaceScope,
  installationId: string,
  opts: { status?: DeliveryStatus | undefined; cursor?: AuditCursor | null },
): Promise<{ items: DeliveryView[]; nextCursor: string | null }> {
  let q = getDb(d1)
    .k.selectFrom("plugin_delivery")
    .select(DELIVERY_COLUMNS)
    .where("installation_id", "=", liveInstallationId(scope.workspaceId, installationId))
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(PLUGIN_DELIVERY_PAGE_SIZE + 1);
  if (opts.status) q = q.where("status", "=", opts.status);
  if (opts.cursor) {
    const { at, id } = opts.cursor;
    q = q.where((eb) => eb(eb.refTuple("created_at", "id"), "<", eb.tuple(at, id)));
  }
  const rows = (await q.execute()) as DeliveryRow[];
  const page = rows.slice(0, PLUGIN_DELIVERY_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map(toView),
    nextCursor:
      rows.length > PLUGIN_DELIVERY_PAGE_SIZE && last
        ? encodeAuditCursor({ at: last.created_at, id: last.id })
        : null,
  };
}

export type RedeliverResult =
  | { ok: true; delivery: DeliveryView }
  | { ok: false; reason: "not_found" | "not_finished" };

const auditTarget = (installationId: string, deliveryId?: string) => ({
  type: "plugin" as const,
  id: installationId,
  snapshot: deliveryId ? { deliveryId } : {},
});

/**
 * Redelivers one delivered or failed delivery (011 FR-010, 012 FR-010): pending again, attempts
 * reset, the same event and idempotency key and its own retry policy. Two queries at most (the
 * second only to explain a refusal).
 */
export async function redeliverDelivery(
  d1: D1Database,
  scope: WorkspaceScope,
  installationId: string,
  deliveryId: string,
): Promise<RedeliverResult> {
  const db = getDb(d1);
  const now = clock().now();
  const installation = liveInstallationId(scope.workspaceId, installationId);
  const [updated] = await db.batch([
    db.k
      .updateTable("plugin_delivery")
      .set({ status: "pending", attempts: 0, next_attempt_at: now, updated_at: now })
      .where("id", "=", deliveryId)
      .where("status", "in", ["failed", "delivered"])
      .where("installation_id", "=", installation)
      .returning(DELIVERY_COLUMNS),
    auditWhenChanged(d1, {
      action: "plugin.replayed",
      actor: scope.actor,
      target: auditTarget(installationId, deliveryId),
      workspaceId: scope.workspaceId,
      details: { deliveries: 1 },
    }),
  ]);
  const row = updated?.rows[0] as DeliveryRow | undefined;
  if (row) return { ok: true, delivery: toView(row) };
  const exists = await db.k
    .selectFrom("plugin_delivery")
    .select("id")
    .where("id", "=", deliveryId)
    .where("installation_id", "=", installation)
    .executeTakeFirst();
  return { ok: false, reason: exists ? "not_finished" : "not_found" };
}

/** Redelivers up to PLUGIN_REPLAY_BATCH failed deliveries, oldest first. One query. */
export async function redeliverFailed(
  d1: D1Database,
  scope: WorkspaceScope,
  installationId: string,
): Promise<number> {
  const db = getDb(d1);
  const now = clock().now();
  const installation = liveInstallationId(scope.workspaceId, installationId);
  const [updated] = await db.batch([
    raw(
      db,
      sql`update plugin_delivery set status = 'pending', attempts = 0, next_attempt_at = ${now},
          updated_at = ${now}
        where id in (select id from plugin_delivery where installation_id = ${installation}
          and status = 'failed' order by created_at limit ${PLUGIN_REPLAY_BATCH})`,
    ),
    auditWhenChanged(d1, {
      action: "plugin.replayed",
      actor: scope.actor,
      target: auditTarget(installationId),
      workspaceId: scope.workspaceId,
      details: { failed: true },
    }),
  ]);
  return updated?.changes ?? 0;
}

/**
 * Records an admin's test delivery once it was tried (012 R9): one attempt, no change event, a
 * `test:` idempotency key, never retried. One query.
 */
export async function recordTestDelivery(
  d1: D1Database,
  scope: WorkspaceScope,
  input: {
    id: string;
    installationId: string;
    event: string;
    version: number;
    subjectId: string;
    payload: string;
    outcome: Pick<DeliveryOutcome, "ok" | "status" | "answer">;
  },
): Promise<DeliveryView> {
  const now = clock().now();
  const status = input.outcome.ok ? "delivered" : "failed";
  const db = getDb(d1);
  // Only while the installation is live in this workspace (constitution VI).
  await db.batch([
    raw(
      db,
      sql`insert into plugin_delivery (id, installation_id, change_event_id, event, event_version,
          idempotency_key, subject_id, sequence, payload, status, attempts, max_attempts, test,
          next_attempt_at, last_status, last_answer, created_at, updated_at)
        select ${input.id}, ${input.installationId}, null, ${input.event}, ${input.version},
          ${`test:${input.id}`}, ${input.subjectId}, 0, ${input.payload}, ${status}, 1, 1, 1,
          ${now}, ${input.outcome.status}, ${input.outcome.answer}, ${now}, ${now}
        where exists ${liveInstallationId(scope.workspaceId, input.installationId)}`,
    ),
  ]);
  return {
    id: input.id,
    event: input.event,
    eventVersion: input.version,
    subjectId: input.subjectId,
    idempotencyKey: `test:${input.id}`,
    status,
    attempts: 1,
    maxAttempts: 1,
    test: true,
    nextAttemptAt: null,
    lastStatus: input.outcome.status,
    lastAnswer: input.outcome.answer,
    createdAt: now,
    updatedAt: now,
  };
}

/** Deletes deliveries and runs older than 30 days, in retention chunks (FR-010). */
export async function purgeOldPluginDeliveries(d1: D1Database, now: number): Promise<number> {
  const cutoff = now - PLUGIN_DELIVERY_RETENTION_MS;
  let total = 0;
  for (const table of ["plugin_delivery", "plugin_run"] as const) {
    for (let i = 0; i < RETENTION_MAX_CHUNKS; i++) {
      const { meta } = await d1
        .prepare(
          `delete from ${table} where id in (select id from ${table} where created_at < ? limit ?)`,
        )
        .bind(cutoff, RETENTION_CHUNK)
        .run();
      if (table === "plugin_delivery") total += meta.changes;
      if (meta.changes < RETENTION_CHUNK) break;
    }
  }
  return total;
}

/**
 * Claims this minute's scheduled runs for every live installation of each plugin and schedule
 * (research R8). The unique `(installation, cron, minute)` makes a doubled cron a no-op; only new
 * rows come back. One query.
 */
export async function claimRuns(
  d1: D1Database,
  due: readonly { pluginId: string; cron: string }[],
  minute: number,
): Promise<string[]> {
  if (due.length === 0) return [];
  const db = getDb(d1);
  const now = clock().now();
  const results = await db.batch(
    due.map(({ pluginId, cron }) =>
      raw(
        db,
        sql`insert into plugin_run (id, installation_id, cron, minute, status, created_at)
          select lower(hex(randomblob(16))), i.id, ${cron}, ${minute}, 'pending', ${now}
          from plugin_installation i join organization o on o.id = i.workspace_id
          where i.plugin_id = ${pluginId} and i.uninstalled_at is null and i.disabled_at is null
            and o.archivedAt is null
          on conflict (installation_id, cron, minute) do nothing
          returning id`,
      ),
    ),
  );
  return results.flatMap((r) => r.rows.map((row) => row.id as string));
}

export interface RunRecord {
  id: string;
  installationId: string;
  cron: string;
  minute: number;
}

/** A pending run, or null when it already ran or doesn't exist. One query. */
export async function pendingRun(d1: D1Database, runId: string): Promise<RunRecord | null> {
  const row = await getDb(d1)
    .k.selectFrom("plugin_run")
    .select(["id", "installation_id", "cron", "minute"])
    .where("id", "=", runId)
    .where("status", "=", "pending")
    .executeTakeFirst();
  return row
    ? { id: row.id, installationId: row.installation_id, cron: row.cron, minute: row.minute }
    : null;
}

/** Marks a run done or failed. Runs aren't retried: the next matching minute runs again. */
export async function finishRun(d1: D1Database, runId: string, ok: boolean): Promise<void> {
  await getDb(d1)
    .k.updateTable("plugin_run")
    .set({ status: ok ? "done" : "failed" })
    .where("id", "=", runId)
    .where("status", "=", "pending")
    .execute();
}
