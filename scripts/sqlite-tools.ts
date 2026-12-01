/**
 * Local SQLite helpers for the operator scripts (feature 015 research R7, R8), on Node's built-in
 * `node:sqlite`, which has FTS5 and enforces foreign keys like D1.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The migrations as git names them, relative to the repository root. */
export const MIGRATIONS_DIR = "apps/server/migrations";
/** The same folder on disk, wherever the script is run from. */
export const MIGRATIONS_PATH = join(import.meta.dirname, "..", MIGRATIONS_DIR);
/** Numbered migrations only (`0001_initial.sql`). */
export const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;
const FTS_SHADOW = /_(data|idx|content|docsize|config)$/;

export function openMemory(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

/** Runs SQL in one transaction, as D1 runs a migration or an imported file. */
export function applySql(db: DatabaseSync, sql: string): void {
  db.exec("BEGIN");
  try {
    db.exec(sql);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function migrationFiles(dir = MIGRATIONS_PATH): string[] {
  return readdirSync(dir)
    .filter((f) => MIGRATION_FILE.test(f))
    .sort();
}

export const readMigration = (name: string, dir = MIGRATIONS_PATH) =>
  readFileSync(join(dir, name), "utf8");

/** Every user table's row count, leaving out internal and FTS5 internal tables. */
export function tableCounts(db: DatabaseSync): Record<string, number> {
  const tables = db
    .prepare(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite%' and substr(name, 1, 4) != '_cf_' order by name",
    )
    .all() as { name: string }[];
  const virtual = new Set(
    (
      db
        .prepare(
          "select name from sqlite_master where type = 'table' and sql like 'CREATE VIRTUAL TABLE%'",
        )
        .all() as { name: string }[]
    ).map((r) => r.name),
  );
  const counts: Record<string, number> = {};
  for (const { name } of tables) {
    const shadowOf = name.replace(FTS_SHADOW, "");
    if (shadowOf !== name && virtual.has(shadowOf)) continue;
    const row = db.prepare(`select count(*) as n from "${name.replaceAll('"', '""')}"`).get() as {
      n: number;
    };
    counts[name] = Number(row.n);
  }
  return counts;
}

/** What `integrity_check` and `foreign_key_check` report; empty when both pass. */
export function integrityProblems(db: DatabaseSync): string[] {
  const problems: string[] = [];
  const integrity = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
  for (const r of integrity) {
    if (r.integrity_check !== "ok") problems.push(`integrity: ${r.integrity_check}`);
  }
  const fks = db.prepare("PRAGMA foreign_key_check").all() as { table: string; parent: string }[];
  for (const r of fks)
    problems.push(`foreign key: a row of ${r.table} points at a missing ${r.parent}`);
  return problems;
}
