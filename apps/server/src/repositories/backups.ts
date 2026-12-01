/**
 * Database backups (feature 015 data-model.md `backup`, research R3, R5, R6). Deployment-wide: no
 * workspace scope, because a backup holds every workspace. Only the backup job and deployment-admin
 * routes call these.
 */
import { sql } from "kysely";
import type { Backup as BackupRow } from "../db/types";
import { newId } from "../lib/ids";
import type { SchemaObject, TableInfo, TablePlan } from "../lib/sql-dump";
import { quoteIdent } from "../lib/sql-dump";
import { clock } from "../ports/clock";
import { type AuditEntryInput, auditWhenChanged } from "./audit";
import { getDb } from "./db";

export type BackupStatus = BackupRow["status"];
export type BackupTrigger = BackupRow["trigger"];

export interface Backup {
  id: string;
  status: BackupStatus;
  trigger: BackupTrigger;
  startedBy: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  step: number;
  plan: TablePlan[] | null;
  tableIndex: number;
  afterRowid: number | null;
  pieces: number;
  bytes: number;
  rows: number;
  rowCounts: Record<string, number>;
  /** The R2 keys of the pieces, in order. */
  pieceKeys: string[];
  migration: string | null;
  error: string | null;
}

type Row = Omit<
  BackupRow,
  "bytes" | "pieces" | "rows" | "row_counts" | "step" | "table_index" | "piece_keys"
> & {
  piece_keys: string;
  bytes: number;
  pieces: number;
  rows: number;
  row_counts: string;
  step: number;
  table_index: number;
};

function toBackup(r: Row): Backup {
  return {
    id: r.id,
    status: r.status,
    trigger: r.trigger,
    startedBy: r.started_by,
    startedAt: r.started_at,
    updatedAt: r.updated_at,
    finishedAt: r.finished_at,
    step: r.step,
    plan: r.plan ? (JSON.parse(r.plan) as TablePlan[]) : null,
    tableIndex: r.table_index,
    afterRowid: r.after_rowid,
    pieces: r.pieces,
    bytes: r.bytes,
    rows: r.rows,
    rowCounts: JSON.parse(r.row_counts) as Record<string, number>,
    pieceKeys: JSON.parse(r.piece_keys) as string[],
    migration: r.migration,
    error: r.error,
  };
}

const select = (d1: D1Database) => getDb(d1).k.selectFrom("backup").selectAll();

export async function getBackup(d1: D1Database, id: string): Promise<Backup | null> {
  const row = await select(d1).where("id", "=", id).executeTakeFirst();
  return row ? toBackup(row as Row) : null;
}

/**
 * Starts a backup unless one is running (FR-001; the partial unique index backs this up). A manual
 * start writes its audit entry in the same batch. Null when one is already running.
 */
export async function startBackup(
  d1: D1Database,
  input: { trigger: BackupTrigger; actor: AuditEntryInput["actor"]; now: number },
): Promise<Backup | null> {
  const db = getDb(d1);
  const id = newId();
  const statements = [
    db.k
      .insertInto("backup")
      .columns(["id", "status", "trigger", "started_by", "started_at", "updated_at"])
      .expression(
        db.k
          .selectNoFrom([
            sql.lit(id).as("id"),
            sql.lit("running").as("status"),
            sql<string>`${input.trigger}`.as("trigger"),
            sql<string | null>`${input.actor?.userId ?? null}`.as("started_by"),
            sql<number>`${input.now}`.as("started_at"),
            sql<number>`${input.now}`.as("updated_at"),
          ])
          .where(({ not, exists, selectFrom }) =>
            not(exists(selectFrom("backup").select("id").where("status", "=", "running"))),
          ),
      ),
    ...(input.actor
      ? [
          auditWhenChanged(d1, {
            action: "backup.started",
            actor: input.actor,
            target: { type: "backup", id },
          }),
        ]
      : []),
    select(d1).where("id", "=", id),
  ];
  const results = await db.batch(statements);
  const row = results.at(-1)?.rows[0];
  return row ? toBackup(row as unknown as Row) : null;
}

/** What a backup needs to know about the schema (research R2): one batch plus one per table. */
export async function readSchema(d1: D1Database): Promise<{
  objects: SchemaObject[];
  info: Record<string, TableInfo>;
  migration: string | null;
}> {
  const [objects, migrations] = await d1.batch([
    d1.prepare("select type, name, tbl_name, sql from sqlite_master order by rowid"),
    d1.prepare("select name from d1_migrations order by id desc limit 1"),
  ]);
  const schema = (objects?.results ?? []) as SchemaObject[];
  const tables = schema.filter((o) => o.type === "table" && o.sql !== null);
  // Two pragmas per table, in one batch.
  const pragmas = await d1.batch(
    tables.flatMap((t) => [
      d1.prepare(`PRAGMA table_info(${quoteIdent(t.name)})`),
      d1.prepare(`PRAGMA foreign_key_list(${quoteIdent(t.name)})`),
    ]),
  );
  const info: Record<string, TableInfo> = {};
  tables.forEach((t, i) => {
    const columns = (pragmas[2 * i]?.results ?? []) as { name: string; type: string; pk: number }[];
    const fks = (pragmas[2 * i + 1]?.results ?? []) as {
      id: number;
      table: string;
      from: string;
      to: string | null;
    }[];
    info[t.name] = {
      columns: columns.map((c) => ({ name: c.name, type: c.type, pk: Number(c.pk) })),
      foreignKeys: fks.map((f) => ({
        id: Number(f.id),
        table: f.table,
        from: f.from,
        to: f.to ?? null,
      })),
    };
  });
  const last = (migrations?.results?.[0] as { name?: string } | undefined)?.name ?? null;
  return { objects: schema, info, migration: last };
}

/** A page of a table's rows after `afterRowid`, as arrays: the rowid first, then the plan's columns. */
export async function readPage(
  d1: D1Database,
  table: TablePlan,
  afterRowid: number | null,
  limit: number,
): Promise<unknown[][]> {
  const columns = table.columns.map(quoteIdent).join(", ");
  return d1
    .prepare(
      `select rowid, ${columns} from ${quoteIdent(table.name)} where rowid > ? order by rowid limit ?`,
    )
    .bind(afterRowid ?? Number.MIN_SAFE_INTEGER, limit)
    .raw();
}

/**
 * Records a step and its piece's key, only if no one else did it first (research R3). False when
 * it lost.
 */
export async function advanceBackup(
  d1: D1Database,
  id: string,
  fromStep: number,
  pieceKey: string,
  patch: Partial<{
    plan: TablePlan[];
    tableIndex: number;
    afterRowid: number | null;
    rowCounts: Record<string, number>;
    rows: number;
    addBytes: number;
    migration: string | null;
    complete: boolean;
  }>,
  now: number,
): Promise<boolean> {
  const result = await getDb(d1)
    .k.updateTable("backup")
    .set((eb) => ({
      step: fromStep + 1,
      pieces: fromStep + 1,
      updated_at: now,
      bytes: eb("bytes", "+", patch.addBytes ?? 0),
      piece_keys: sql<string>`json_insert(piece_keys, '$[#]', ${pieceKey})`,
      ...(patch.plan ? { plan: JSON.stringify(patch.plan) } : {}),
      ...(patch.tableIndex !== undefined ? { table_index: patch.tableIndex } : {}),
      ...(patch.afterRowid !== undefined ? { after_rowid: patch.afterRowid } : {}),
      ...(patch.rowCounts ? { row_counts: JSON.stringify(patch.rowCounts) } : {}),
      ...(patch.rows !== undefined ? { rows: patch.rows } : {}),
      ...(patch.migration !== undefined ? { migration: patch.migration } : {}),
      ...(patch.complete ? { status: "complete" as const, finished_at: now } : {}),
    }))
    .where("id", "=", id)
    .where("status", "=", "running")
    .where("step", "=", fromStep)
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/** Marks a running backup failed with its reason, cut to fit. */
export async function failBackup(
  d1: D1Database,
  id: string,
  reason: string,
  now: number,
): Promise<boolean> {
  const result = await getDb(d1)
    .k.updateTable("backup")
    .set({ status: "failed", error: reason.slice(0, 500), finished_at: now, updated_at: now })
    .where("id", "=", id)
    .where("status", "=", "running")
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/** Running backups with no progress since `before` (research R3). */
export async function stalledBackups(d1: D1Database, before: number): Promise<Backup[]> {
  const rows = await select(d1)
    .where("status", "=", "running")
    .where("updated_at", "<", before)
    .execute();
  return rows.map((r) => toBackup(r as Row));
}

/**
 * The newest backups, the database's size and when one last completed, in one batch (R6). D1
 * reports the size after every query as `meta.size_after`.
 */
export async function listBackups(
  d1: D1Database,
  limit: number,
): Promise<{ backups: Backup[]; databaseBytes: number; lastCompleteAt: number | null }> {
  const [list, last] = await d1.batch([
    d1.prepare("select * from backup order by started_at desc, id desc limit ?").bind(limit),
    d1.prepare("select max(finished_at) as at from backup where status = 'complete'"),
  ]);
  const meta = (last?.meta ?? {}) as { size_after?: number };
  return {
    backups: ((list?.results ?? []) as Row[]).map(toBackup),
    databaseBytes: Number(meta.size_after ?? 0),
    lastCompleteAt: ((last?.results?.[0] as { at?: number | null } | undefined)?.at ?? null) as
      | number
      | null,
  };
}

/** A complete backup, with its download audited in the same batch. Null when not downloadable. */
export async function backupForDownload(
  d1: D1Database,
  id: string,
  actor: NonNullable<AuditEntryInput["actor"]>,
): Promise<Backup | null> {
  const db = getDb(d1);
  const [rows] = await db.batch([
    select(d1).where("id", "=", id).where("status", "=", "complete"),
    db.k
      .insertInto("audit_log_entry")
      .columns([
        "id",
        "at",
        "actor_user_id",
        "actor_snapshot",
        "action",
        "target_type",
        "target_id",
        "target_snapshot",
        "workspace_id",
        "details",
      ])
      .expression(
        db.k
          .selectFrom("backup")
          .select([
            sql.lit(newId()).as("id"),
            sql<number>`${clock().now()}`.as("at"),
            sql<string>`${actor.userId}`.as("actor_user_id"),
            sql<string>`${JSON.stringify({ name: actor.name, email: actor.email })}`.as(
              "actor_snapshot",
            ),
            sql.lit("backup.downloaded").as("action"),
            sql.lit("backup").as("target_type"),
            "id as target_id",
            sql.lit("{}").as("target_snapshot"),
            sql<null>`null`.as("workspace_id"),
            sql.lit("{}").as("details"),
          ])
          .where("id", "=", id)
          .where("status", "=", "complete"),
      ),
  ]);
  const row = rows?.rows[0];
  return row ? toBackup(row as unknown as Row) : null;
}

/** Every backup's ID, status, start, finish and pieces, for retention (R5). */
export async function allBackups(d1: D1Database): Promise<Backup[]> {
  const rows = await select(d1).orderBy("started_at", "desc").execute();
  return rows.map((r) => toBackup(r as Row));
}

export async function deleteBackups(d1: D1Database, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await getDb(d1)
    .k.deleteFrom("backup")
    .where("id", "in", [...ids])
    .execute();
}

/** The active deployment admins' addresses, for the failure email (FR-007). */
export async function deploymentAdminEmails(d1: D1Database): Promise<string[]> {
  const rows = await getDb(d1)
    .k.selectFrom("user")
    .select("email")
    .where("role", "=", "deployment_admin")
    .where("banned", "=", 0)
    .execute();
  return rows.map((r) => r.email);
}
