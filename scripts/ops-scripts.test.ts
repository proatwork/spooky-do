/**
 * Feature 015 (FR-009, FR-010): `backup:verify` on a backup of a real, migrated and seeded SQLite
 * database (gzip in several members, like a download), and `upgrade:test` catching a migration
 * that breaks on existing data. Run with `pnpm test:scripts` (Node's test runner).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  finalLines,
  planTables,
  rowStatements,
  type SchemaObject,
  schemaLines,
  type TableInfo,
} from "../apps/server/src/lib/sql-dump.ts";
import { verifyBackupText } from "./backup-verify.ts";
import {
  applySql,
  migrationFiles,
  openMemory,
  readMigration,
  tableCounts,
} from "./sqlite-tools.ts";
import { changedMigrations, SEED_AFTER, upgradeProblems } from "./upgrade-test.ts";

const SEED = readFileSync(new URL("upgrade-seed.sql", import.meta.url), "utf8");

function migratedAndSeeded(): DatabaseSync {
  const db = openMemory();
  for (const f of migrationFiles()) {
    applySql(db, readMigration(f));
    if (f === SEED_AFTER) applySql(db, SEED);
  }
  return db;
}

/** A backup of a local database, made with the same module the Worker uses. */
function dump(db: DatabaseSync): string {
  const objects = db
    .prepare("select type, name, tbl_name, sql from sqlite_master order by rowid")
    .all() as unknown as SchemaObject[];
  const info: Record<string, TableInfo> = {};
  for (const t of objects.filter((o) => o.type === "table" && o.sql !== null)) {
    const q = `"${t.name.replaceAll('"', '""')}"`;
    info[t.name] = {
      columns: (
        db.prepare(`PRAGMA table_info(${q})`).all() as { name: string; type: string; pk: number }[]
      ).map((c) => ({ name: c.name, type: c.type, pk: Number(c.pk) })),
      foreignKeys: (
        db.prepare(`PRAGMA foreign_key_list(${q})`).all() as {
          id: number;
          table: string;
          from: string;
          to: string | null;
        }[]
      ).map((f) => ({ id: Number(f.id), table: f.table, from: f.from, to: f.to ?? null })),
    };
  }
  const plan = planTables(objects, info);
  const lines = schemaLines({ id: "local" }, objects);
  const counts: Record<string, number> = {};
  for (const table of plan) {
    const cols = table.columns.map((c) => `"${c}"`).join(", ");
    const rows = db.prepare(`select ${cols} from "${table.name}" order by rowid`).all() as Record<
      string,
      unknown
    >[];
    counts[table.name] = rows.length;
    for (const row of rows) lines.push(...rowStatements(table, Object.values(row)));
  }
  lines.push(...finalLines(objects, plan, counts));
  return `${lines.join("\n")}\n`;
}

describe("backup:verify", () => {
  const db = migratedAndSeeded();
  const text = dump(db);

  it("accepts a whole backup read from several gzip members", () => {
    const half = text.indexOf("\n", text.length / 2) + 1;
    const file = Buffer.concat([gzipSync(text.slice(0, half)), gzipSync(text.slice(half))]);
    const verdict = verifyBackupText(gunzipSync(file).toString("utf8"));
    assert.deepEqual(verdict.problems, []);
    assert.deepEqual(verdict.warnings, []);
    const before = tableCounts(db);
    assert.equal(verdict.counts.task, 3);
    assert.equal(verdict.counts.comment, before.comment);
    assert.equal(verdict.counts.task_fts, before.task_fts);
  });

  it("refuses a file that isn't a backup, or is cut short", () => {
    assert.deepEqual(verifyBackupText("select 1;").problems, ["This isn't a PPM backup."]);
    const cut = text.slice(0, text.lastIndexOf("-- ppm-backup rows"));
    assert.ok(
      verifyBackupText(cut).problems.includes(
        "The backup has no row counts at its end: it's cut short.",
      ),
    );
  });

  it("reports more rows than recorded as a problem, fewer as a warning", () => {
    const more = text.replace(/"task":3/, '"task":2');
    assert.match(
      verifyBackupText(more).problems.join("\n"),
      /task: 3 rows, but the backup recorded 2/,
    );
    const fewer = text.replace(/"task":3/, '"task":4');
    assert.deepEqual(verifyBackupText(fewer).problems, []);
    assert.match(
      verifyBackupText(fewer).warnings.join("\n"),
      /task: 1 rows written during the backup/,
    );
  });
});

describe("upgrade:test", () => {
  const files = migrationFiles();

  it("applies every migration over the seed with nothing lost", () => {
    assert.deepEqual(upgradeProblems(files, SEED), []);
  });

  it("catches a later migration that drops existing rows or fails on them", () => {
    const read = (f: string) =>
      f === "9998_drop.sql"
        ? "delete from comment;"
        : f === "9999_strict.sql"
          ? "update task set title = '' where id = 't_1';"
          : readMigration(f);
    assert.match(
      upgradeProblems([...files, "9998_drop.sql"], SEED, read).join("\n"),
      /comment lost rows/,
    );
    assert.match(
      upgradeProblems([...files, "9999_strict.sql"], SEED, read).join("\n"),
      /9999_strict\.sql failed on existing data/,
    );
  });

  it("finds no released migration changed against this commit", () => {
    assert.deepEqual(changedMigrations("HEAD"), []);
  });

  it("refuses a ref that doesn't exist instead of passing", () => {
    assert.throws(() => changedMigrations("v9.9.9-nope"), /isn't a commit, tag or branch/);
  });
});
