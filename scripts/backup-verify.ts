/**
 * `pnpm backup:verify <ppm-backup-….sql.gz>` (feature 015 FR-009, research R7): loads a downloaded
 * backup into an in-memory SQLite database in one transaction, as a restore would, then checks its
 * integrity, its foreign keys and each table's rows against the counts the backup recorded.
 * Exits 1 when anything is wrong.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { BACKUP_MARKER, recordedRowCounts } from "../apps/server/src/lib/sql-dump.ts";
import { applySql, integrityProblems, openMemory, tableCounts } from "./sqlite-tools.ts";

export interface Verdict {
  counts: Record<string, number>;
  problems: string[];
  /** Rows a restore dropped because their parent wasn't in the backup (written meanwhile). */
  warnings: string[];
}

export function verifyBackupText(text: string): Verdict {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!text.startsWith(`${BACKUP_MARKER} v1 `)) {
    return { counts: {}, problems: ["This isn't a PPM backup."], warnings };
  }
  const recorded = recordedRowCounts(text);
  if (!recorded) problems.push("The backup has no row counts at its end: it's cut short.");
  const db = openMemory();
  try {
    const statements = text.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("--"));
    applySql(db, statements.join("\n"));
  } catch (error) {
    problems.push(`The restore failed: ${error instanceof Error ? error.message : String(error)}`);
    return { counts: {}, problems, warnings };
  }
  const counts = tableCounts(db);
  for (const [table, expected] of Object.entries(recorded ?? {})) {
    const actual = counts[table];
    if (actual === undefined) problems.push(`${table}: missing`);
    else if (actual > expected)
      problems.push(`${table}: ${actual} rows, but the backup recorded ${expected}`);
    else if (actual < expected) {
      warnings.push(`${table}: ${expected - actual} rows written during the backup were left out`);
    }
  }
  problems.push(...integrityProblems(db));
  return { counts, problems, warnings };
}

function main(file: string | undefined): number {
  if (!file) {
    console.error("Usage: pnpm backup:verify <ppm-backup-….sql.gz>");
    return 1;
  }
  const bytes = readFileSync(file);
  // A download is several gzip members joined; Node reads them all.
  const text = (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
  const verdict = verifyBackupText(text);
  for (const [table, n] of Object.entries(verdict.counts)) console.log(`${table.padEnd(32)} ${n}`);
  for (const w of verdict.warnings) console.warn(`Warning: ${w}`);
  if (verdict.problems.length > 0) {
    for (const p of verdict.problems) console.error(p);
    return 1;
  }
  console.log("Backup is valid.");
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv[2]);
