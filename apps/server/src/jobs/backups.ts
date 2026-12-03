/**
 * Database backups to R2 (feature 015 research R3–R5). The daily cron, or "Back up now", starts a
 * backup row; each message on `ppm-backups` then writes one gzip piece and queues the next:
 *
 * - step 0 writes the schema and stores the table plan;
 * - later steps write rows, table by table in `rowid` order, up to a size and query budget;
 * - the last step writes the indexes, triggers and row counts, and completes the backup.
 *
 * A redelivered step rewrites the same piece; the conditional advance keeps the row consistent.
 */
import {
  BACKUP_FAILED_KEEP_DAYS,
  BACKUP_KEEP_MONTHS,
  BACKUP_KEEP_NEWEST,
  BACKUP_STALLED_MS,
  deploymentSettingsPath,
} from "@ppm/shared";
import { backupFailedEmail } from "../email/backup-failed";
import { fromOf, senderForSetup } from "../email/sender";
import { readConfig } from "../env";
import { newId } from "../lib/ids";
import {
  finalLines,
  planTables,
  rowStatements,
  schemaLines,
  type TablePlan,
} from "../lib/sql-dump";
import { clock } from "../ports/clock";
import { type BackupStore, r2BackupStore } from "../ports/storage";
import type { AuditEntryInput } from "../repositories/audit";
import {
  advanceBackup,
  allBackups,
  type Backup,
  type BackupTrigger,
  deleteBackups,
  deploymentAdminEmails,
  failBackup,
  getBackup,
  readPage,
  readSchema,
  stalledBackups,
  startBackup,
} from "../repositories/backups";
import { getSetup } from "../repositories/email-setup";

/** The queue's name in wrangler.jsonc. */
export const BACKUP_QUEUE_NAME = "ppm-backups";
/**
 * Deliveries of one step: the first and `max_retries` (5) of `ppm-backups`. The last one records
 * the failure instead of going to the DLQ.
 */
export const BACKUP_STEP_MAX_ATTEMPTS = 6;
/** Seconds between attempts of a failed step. */
export const BACKUP_RETRY_DELAY_S = 60;
/** A data step stops after about this much SQL (research R3). */
export const BACKUP_STEP_TARGET_CHARS = 4_000_000;
/** …or after this many page reads, well inside D1's 1,000 queries per invocation. */
export const BACKUP_STEP_MAX_PAGES = 150;
/** Rows per page read: at most a few MB even for the longest rows. */
export const BACKUP_PAGE_ROWS = 200;
const MS_PER_DAY = 86_400_000;

export interface BackupJob {
  kind: "step";
  backupId: string;
}

/** Where a backup's pieces live in the bucket. */
export const backupPrefix = (backupId: string) => `backups/${backupId}/`;
/** Characters of the random part that keeps a duplicate delivery's piece apart. */
const PIECE_NONCE_LENGTH = 8;

/** A new key for a step's piece: its number, then a random part (research R3). */
export function pieceKey(backupId: string, step: number): string {
  const nonce = newId().slice(0, PIECE_NONCE_LENGTH).toLowerCase();
  return `${backupPrefix(backupId)}${String(step).padStart(5, "0")}-${nonce}.sql.gz`;
}

async function gzip(lines: readonly string[]): Promise<Uint8Array> {
  const stream = new Blob([`${lines.join("\n")}\n`])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function putPiece(store: BackupStore, id: string, step: number, lines: readonly string[]) {
  const body = await gzip(lines);
  const key = pieceKey(id, step);
  await store.put(key, body);
  return { key, bytes: body.byteLength };
}

/** A step that lost its race removes its own piece; the winner's stays. */
async function dropLoser(store: BackupStore, key: string): Promise<"skip"> {
  await store.delete([key]).catch(() => {});
  return "skip";
}

/** Starts a backup and queues its first step; null when one is already running. */
export async function beginBackup(
  env: Env,
  trigger: BackupTrigger,
  actor: AuditEntryInput["actor"] = null,
): Promise<Backup | null> {
  const backup = await startBackup(env.DB, { trigger, actor, now: clock().now() });
  if (backup)
    await env.BACKUP_QUEUE.send({ kind: "step", backupId: backup.id } satisfies BackupJob);
  return backup;
}

/** One step of a backup. "next" when another step should follow. */
export async function runBackupStep(env: Env, backupId: string): Promise<"next" | "done" | "skip"> {
  const backup = await getBackup(env.DB, backupId);
  if (backup?.status !== "running") return "skip";
  const store = r2BackupStore(env.BACKUPS);
  const step = backup.step;

  if (step === 0) {
    const schema = await readSchema(env.DB);
    const plan = planTables(schema.objects, schema.info);
    const header = { id: backup.id, startedAt: backup.startedAt, migration: schema.migration };
    const piece = await putPiece(store, backup.id, step, schemaLines(header, schema.objects));
    const rowCounts = Object.fromEntries(plan.map((t) => [t.name, 0]));
    const moved = await advanceBackup(
      env.DB,
      backup.id,
      step,
      piece.key,
      {
        plan,
        rowCounts,
        addBytes: piece.bytes,
        migration: schema.migration,
        tableIndex: 0,
        afterRowid: null,
      },
      clock().now(),
    );
    return moved ? "next" : dropLoser(store, piece.key);
  }

  const plan = backup.plan ?? [];
  if (backup.tableIndex < plan.length) {
    const lines: string[] = [];
    const rowCounts = { ...backup.rowCounts };
    let rows = backup.rows;
    let size = 0;
    let pages = 0;
    let tableIndex = backup.tableIndex;
    let after = backup.afterRowid;
    while (
      tableIndex < plan.length &&
      size < BACKUP_STEP_TARGET_CHARS &&
      pages < BACKUP_STEP_MAX_PAGES
    ) {
      const table = plan[tableIndex] as TablePlan;
      const page = await readPage(env.DB, table, after, BACKUP_PAGE_ROWS);
      pages++;
      for (const [rowid, ...values] of page) {
        for (const line of rowStatements(table, values)) {
          lines.push(line);
          size += line.length;
        }
        after = Number(rowid);
        rows++;
        rowCounts[table.name] = (rowCounts[table.name] ?? 0) + 1;
      }
      if (page.length < BACKUP_PAGE_ROWS) {
        tableIndex++;
        after = null;
      }
    }
    const piece = await putPiece(store, backup.id, step, lines);
    const moved = await advanceBackup(
      env.DB,
      backup.id,
      step,
      piece.key,
      { tableIndex, afterRowid: after, rowCounts, rows, addBytes: piece.bytes },
      clock().now(),
    );
    return moved ? "next" : dropLoser(store, piece.key);
  }

  const schema = await readSchema(env.DB);
  const piece = await putPiece(
    store,
    backup.id,
    step,
    finalLines(schema.objects, plan, backup.rowCounts),
  );
  const done = await advanceBackup(
    env.DB,
    backup.id,
    step,
    piece.key,
    { addBytes: piece.bytes, complete: true },
    clock().now(),
  );
  return done ? "done" : dropLoser(store, piece.key);
}

/** The `ppm-backups` consumer: one step per message; the last attempt records the failure. */
export async function backupBatch(batch: MessageBatch<BackupJob>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    const { backupId } = message.body;
    try {
      const outcome = await runBackupStep(env, backupId);
      if (outcome === "next")
        await env.BACKUP_QUEUE.send({ kind: "step", backupId } satisfies BackupJob);
      message.ack();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error("backup step failed", backupId, reason);
      if (message.attempts >= BACKUP_STEP_MAX_ATTEMPTS) {
        if (await failBackup(env.DB, backupId, reason, clock().now())) {
          await notifyBackupFailed(env, backupId);
        }
        message.ack();
      } else message.retry({ delaySeconds: BACKUP_RETRY_DELAY_S });
    }
  }
}

/** Emails the active deployment admins that a backup failed (FR-007). Never throws. */
export async function notifyBackupFailed(env: Env, backupId: string): Promise<void> {
  try {
    const backup = await getBackup(env.DB, backupId);
    const setup = await getSetup(env.DB);
    if (!backup || setup?.enabled !== 1) return;
    const config = readConfig(env as unknown as Record<string, unknown>);
    const sender = await senderForSetup(setup, config.secretsKey, env.EMAIL_API_BASE_URL);
    const time = `${new Date(backup.startedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`;
    for (const to of await deploymentAdminEmails(env.DB)) {
      const message = backupFailedEmail({
        to,
        appName: config.appName,
        time,
        reason: backup.error ?? "",
        link: `${setup.app_url}${deploymentSettingsPath("backups")}`,
      });
      await sender
        .send({
          ...message,
          from: fromOf(setup),
          headers: {},
          idempotencyKey: `backup-failed:${backup.id}:${to}`,
        })
        .catch((error: unknown) =>
          console.error(
            "backup failed email failed",
            error instanceof Error ? error.name : "unknown",
          ),
        );
    }
  } catch (error) {
    console.error("backup failed notice failed", error instanceof Error ? error.name : "unknown");
  }
}

/** UTC calendar month, e.g. "2026-12". */
const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);

/**
 * Which backups retention keeps (research R5): running ones, the newest complete ones, the first
 * complete one of each recent month, failed ones younger than the limit, and anything started in
 * the last 35 days. `backups` is newest first.
 */
export function backupsToKeep(backups: readonly Backup[], now: number): Set<string> {
  const keep = new Set<string>();
  const recent = now - BACKUP_FAILED_KEEP_DAYS * MS_PER_DAY;
  const complete = backups.filter((b) => b.status === "complete");
  for (const b of complete.slice(0, BACKUP_KEEP_NEWEST)) keep.add(b.id);
  const months = new Set<string>();
  const current = new Date(now);
  for (let i = 0; i < BACKUP_KEEP_MONTHS; i++) {
    months.add(monthOf(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - i, 1)));
  }
  const firstOfMonth = new Map<string, Backup>();
  for (const b of complete) {
    const m = monthOf(b.startedAt);
    const seen = firstOfMonth.get(m);
    if (months.has(m) && (!seen || b.startedAt < seen.startedAt)) firstOfMonth.set(m, b);
  }
  for (const b of firstOfMonth.values()) keep.add(b.id);
  for (const b of backups) {
    if (b.status === "running" || b.startedAt >= recent) keep.add(b.id);
  }
  return keep;
}

/**
 * The daily part (research R3, R5): fails backups that stopped making progress, then deletes
 * what retention doesn't keep, pieces first.
 */
export async function backupRetention(
  env: Env,
  now: number,
): Promise<{ stalled: number; deleted: number }> {
  const stalled = await stalledBackups(env.DB, now - BACKUP_STALLED_MS);
  for (const b of stalled) {
    if (await failBackup(env.DB, b.id, "The backup stopped making progress.", now)) {
      await notifyBackupFailed(env, b.id);
    }
  }
  const backups = await allBackups(env.DB);
  const keep = backupsToKeep(backups, now);
  const gone = backups.filter((b) => !keep.has(b.id));
  const store = r2BackupStore(env.BACKUPS);
  // Everything under the backup's folder: recorded pieces and any a failed step left behind.
  for (const b of gone) await store.delete(await store.list(backupPrefix(b.id)));
  await deleteBackups(
    env.DB,
    gone.map((b) => b.id),
  );
  return { stalled: stalled.length, deleted: gone.length };
}

/** The pieces of a complete backup joined into one gzip stream (research R4). */
export function backupDownloadStream(env: Env, backup: Backup): ReadableStream<Uint8Array> {
  const store = r2BackupStore(env.BACKUPS);
  const keys = [...backup.pieceKeys];
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const key = keys.shift();
      if (key === undefined) {
        controller.close();
        return;
      }
      const body = await store.get(key);
      if (!body) {
        controller.error(new Error("A piece of the backup is missing."));
        return;
      }
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        controller.enqueue(value as Uint8Array);
      }
    },
  });
}
