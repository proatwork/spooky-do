/**
 * `pnpm upgrade:test [ref]` (constitution II "CI MUST test the upgrade from the previous release";
 * feature 015 research R8):
 *
 * 1. The previous release is `ref`, the latest `v*` tag, or the merge-base with `main`.
 * 2. Released migrations are append-only: each of its migration files must be unchanged here.
 * 3. This branch's migrations are applied in order to an empty SQLite database, with seed data
 *    inserted after SEED_AFTER, so every later migration runs on existing rows.
 * 4. The result must pass integrity and foreign-key checks, and no seeded table may lose rows.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applySql,
  integrityProblems,
  MIGRATION_FILE,
  MIGRATIONS_DIR,
  migrationFiles,
  openMemory,
  readMigration,
  tableCounts,
} from "./sqlite-tools.ts";

/** The migration the seed is written against. */
export const SEED_AFTER = "0010_webhooks.sql";
const SEED_FILE = join(import.meta.dirname, "upgrade-seed.sql");

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

function tryGit(...args: string[]): string | null {
  try {
    return git(...args) || null;
  } catch {
    return null;
  }
}

/** The previous release (research R8), or null when there is none to compare with. */
export function previousRelease(explicit?: string): string | null {
  if (explicit) return explicit;
  // The nearest release tag this branch descends from; a pre-release never outranks its release.
  const tag = tryGit("describe", "--tags", "--abbrev=0", "--match", "v*");
  if (tag) return tag;
  return tryGit("merge-base", "HEAD", "origin/main") ?? tryGit("merge-base", "HEAD", "main");
}

/** Released migrations that were edited or removed since `ref`. Throws for an unknown ref. */
export function changedMigrations(ref: string): string[] {
  if (!tryGit("rev-parse", "--verify", "--quiet", `${ref}^{commit}`)) {
    throw new Error(`${ref} isn't a commit, tag or branch here.`);
  }
  // A release from before the first migration has none to compare.
  const listed = tryGit("ls-tree", "--name-only", `${ref}:${MIGRATIONS_DIR}`) ?? "";
  const released = listed.split("\n").filter((f) => MIGRATION_FILE.test(f));
  const here = new Set(migrationFiles());
  return released.filter(
    (f) => !here.has(f) || git("show", `${ref}:${MIGRATIONS_DIR}/${f}`) !== readMigration(f).trim(),
  );
}

/** Applies every migration with the seed after SEED_AFTER; returns the problems found. */
export function upgradeProblems(
  files: readonly string[],
  seed: string,
  read: (file: string) => string = readMigration,
): string[] {
  const db = openMemory();
  let seeded: Record<string, number> | null = null;
  for (const file of files) {
    try {
      applySql(db, read(file));
    } catch (error) {
      return [`${file} failed${seeded ? " on existing data" : ""}: ${(error as Error).message}`];
    }
    if (file === SEED_AFTER) {
      applySql(db, seed);
      seeded = tableCounts(db);
    }
  }
  if (!seeded) return [`${SEED_AFTER} isn't among the migrations, so the seed never ran.`];
  const problems = integrityProblems(db);
  const after = tableCounts(db);
  for (const [table, n] of Object.entries(seeded)) {
    if (n > 0 && (after[table] ?? 0) < n) {
      problems.push(`${table} lost rows in the upgrade: ${n} before, ${after[table] ?? 0} after`);
    }
  }
  return problems;
}

function main(): number {
  const ref = previousRelease(process.argv[2]);
  console.log(
    ref
      ? `Upgrading from ${ref}.`
      : "No release tag or main branch found: checking the migrations over the seed only.",
  );
  let changed: string[];
  try {
    changed = ref ? changedMigrations(ref) : [];
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
  const problems = [
    ...changed.map((f) => `${f} was released and must not change; add a new migration instead.`),
    ...upgradeProblems(migrationFiles(), readFileSync(SEED_FILE, "utf8")),
  ];
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    return 1;
  }
  console.log("The upgrade applies cleanly to existing data.");
  return 0;
}

if (import.meta.main) process.exitCode = main();
