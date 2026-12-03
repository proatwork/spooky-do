/**
 * Feature 015 User Stories 1 and 5 (FR-001–FR-005, FR-007, FR-011; research R3, R5, R9): backups
 * written step by step to R2, one at a time, failures recorded and emailed, retention, and the
 * daily deletion of expired sign-in rows.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import {
  BACKUP_STEP_MAX_ATTEMPTS,
  type BackupJob,
  backupBatch,
  backupPrefix,
  backupRetention,
  backupsToKeep,
  beginBackup,
  runBackupStep,
} from "../../src/jobs/backups";
import { RETENTION_CRON, scheduled } from "../../src/jobs/handlers";
import { BACKUP_MARKER, recordedRowCounts } from "../../src/lib/sql-dump";
import { advanceBackup, type Backup, getBackup } from "../../src/repositories/backups";
import { purgeExpiredAuth } from "../../src/repositories/sessions";
import { fakeProvider, saveEmailSetup } from "../support/email";
import { createUser } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";

/** The backup queue, kept quiet: tests drive the steps themselves. */
function quietEnv(overrides: Record<string, unknown> = {}) {
  const sent: BackupJob[] = [];
  const quiet = { send: async (m: BackupJob) => void sent.push(m) };
  return { env: { ...env, BACKUP_QUEUE: quiet, ...overrides } as unknown as Env, sent };
}

async function runToEnd(e: Env, id: string): Promise<number> {
  let steps = 0;
  for (;;) {
    steps++;
    const outcome = await runBackupStep(e, id);
    if (outcome !== "next") return steps;
  }
}

async function text(keys: readonly string[]): Promise<string> {
  let out = "";
  for (const key of keys) {
    const object = await env.BACKUPS.get(key);
    expect(object, key).not.toBeNull();
    const stream = (object as R2ObjectBody).body.pipeThrough(new DecompressionStream("gzip"));
    out += await new Response(stream).text();
  }
  return out;
}

async function clearBackups() {
  await env.DB.prepare("delete from backup").run();
}

describe("a backup", () => {
  it("writes the schema, every table's rows and the indexes, then completes", async () => {
    await clearBackups();
    const t = await team();
    const { project } = await createProject(t);
    await createTask(t, project.key, { title: "Back me up" });
    const { env: e, sent } = quietEnv();
    const started = await beginBackup(e, "schedule");
    expect(started?.status).toBe("running");
    expect(sent).toEqual([{ kind: "step", backupId: started?.id }]);
    const steps = await runToEnd(e, started?.id as string);
    const done = (await getBackup(env.DB, started?.id as string)) as Backup;
    expect(done).toMatchObject({ status: "complete", pieces: steps, error: null });
    expect(done.finishedAt).not.toBeNull();
    expect(done.bytes).toBeGreaterThan(0);
    expect(done.migration).toBe("0016_mcp.sql");
    expect(done.rowCounts.task).toBeGreaterThanOrEqual(1);
    expect(done.rows).toBe(Object.values(done.rowCounts).reduce((a, b) => a + b, 0));

    expect(done.pieceKeys).toHaveLength(done.pieces);
    const sql = await text(done.pieceKeys);
    const lines = sql.trimEnd().split("\n");
    expect(lines[0]?.startsWith(`${BACKUP_MARKER} v1 `)).toBe(true);
    expect(lines[1]).toBe("PRAGMA defer_foreign_keys = true;");
    expect(sql).toContain("Back me up");
    // Session rows and lockout counters stay out; their tables don't.
    expect(sql).toContain('CREATE TABLE "session"');
    expect(sql).not.toMatch(/INSERT INTO "session"/);
    expect(sql).not.toMatch(/INSERT INTO "verification"/);
    expect(sql).not.toMatch(/INSERT INTO "task_fts_data"/);
    expect(sql).toMatch(/INSERT INTO "task_fts"/);
    // Triggers come after the data.
    expect(sql.indexOf("CREATE TRIGGER")).toBeGreaterThan(sql.lastIndexOf('INSERT INTO "task"'));
    expect(recordedRowCounts(sql)).toEqual(done.rowCounts);
  });

  it("runs one at a time", async () => {
    await clearBackups();
    const { env: e } = quietEnv();
    const first = await beginBackup(e, "schedule");
    expect(first).not.toBeNull();
    expect(await beginBackup(e, "schedule")).toBeNull();
    await runToEnd(e, first?.id as string);
    expect(await beginBackup(e, "schedule")).not.toBeNull();
  });

  it("records a step once, even when it runs twice", async () => {
    await clearBackups();
    const { env: e } = quietEnv();
    const b = (await beginBackup(e, "schedule")) as Backup;
    expect(await runBackupStep(e, b.id)).toBe("next");
    // A redelivered step 0 lost its race: the row stays where the first run put it.
    expect(await advanceBackup(env.DB, b.id, 0, "late-key", {}, Date.now())).toBe(false);
    expect((await getBackup(env.DB, b.id))?.step).toBe(1);
    await runToEnd(e, b.id);
    expect(await runBackupStep(e, b.id)).toBe("skip");
  });

  it("keeps the winner's piece when a step is delivered twice at once", async () => {
    await clearBackups();
    const { env: e } = quietEnv();
    const b = (await beginBackup(e, "schedule")) as Backup;
    const outcomes = await Promise.all([runBackupStep(e, b.id), runBackupStep(e, b.id)]);
    expect([...outcomes].sort()).toEqual(["next", "skip"]);
    const row = (await getBackup(env.DB, b.id)) as Backup;
    expect(row.step).toBe(1);
    expect(row.pieceKeys).toHaveLength(1);
    const stored = (await env.BACKUPS.list({ prefix: backupPrefix(b.id) })).objects.map(
      (o) => o.key,
    );
    expect(stored).toEqual(row.pieceKeys);
  });

  it("retries a failing step, then marks the backup failed and emails the admins", async () => {
    await clearBackups();
    const admin = await createUser({ role: "deployment_admin" });
    const banned = await createUser({ role: "deployment_admin" });
    await env.DB.prepare('update "user" set banned = 1 where id = ?').bind(banned.id).run();
    await saveEmailSetup(admin.id);
    const email = fakeProvider();
    const broken = { put: async () => Promise.reject(new Error("R2 is down")) };
    const { env: e } = quietEnv({ BACKUPS: broken });
    const b = (await beginBackup(e, "manual", null)) as Backup;
    const message = (attempts: number) => ({
      body: { kind: "step", backupId: b.id },
      ack: vi.fn(),
      retry: vi.fn(),
      attempts,
      id: "m",
      timestamp: new Date(),
    });
    const batchOf = (m: ReturnType<typeof message>) =>
      ({ queue: "ppm-backups", messages: [m] }) as unknown as MessageBatch<BackupJob>;
    const early = message(1);
    await backupBatch(batchOf(early), e);
    expect(early.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
    expect((await getBackup(env.DB, b.id))?.status).toBe("running");

    const last = message(BACKUP_STEP_MAX_ATTEMPTS);
    await backupBatch(batchOf(last), e);
    expect(last.ack).toHaveBeenCalled();
    const failed = await getBackup(env.DB, b.id);
    expect(failed).toMatchObject({ status: "failed", error: "R2 is down" });
    const to = email.sent.map((m) => m.to);
    expect(to).toContain(admin.email);
    expect(to).not.toContain(banned.email);
    expect(email.sent[0]?.subject).toMatch(/backup failed$/);
    expect(email.sent[0]?.text).toContain("didn't finish: R2 is down");
    // Feature 016 FR-016: the link opens Settings → Deployment → Backups.
    expect(email.sent[0]?.text).toContain("/settings/deployment/backups");
  });
});

describe("the nightly run", () => {
  it("starts the backup even when a cleanup fails, then reports the failure", async () => {
    await clearBackups();
    const broken = {
      ...env.BACKUPS,
      list: async () => Promise.reject(new Error("R2 list failed")),
    };
    const { env: e, sent } = quietEnv({ BACKUPS: broken });
    await env.DB.prepare(
      "insert into backup (id, status, \"trigger\", started_at, updated_at, finished_at) values ('ancient', 'failed', 'schedule', 0, 0, 0)",
    ).run();
    const controller = { cron: RETENTION_CRON, scheduledTime: Date.now(), noRetry() {} };
    await expect(scheduled(controller as ScheduledController, e)).rejects.toThrow("R2 list failed");
    expect(sent).toHaveLength(1);
    const running = await env.DB.prepare(
      "select count(*) as n from backup where status = 'running'",
    ).first<{
      n: number;
    }>();
    expect(running?.n).toBe(1);
  });
});

describe("backup retention", () => {
  const DAY = 86_400_000;
  const now = Date.UTC(2026, 11, 1, 3, 17);
  const backup = (id: string, daysAgo: number, status: Backup["status"] = "complete") =>
    ({ id, status, startedAt: now - daysAgo * DAY, pieces: 1 }) as Backup;

  it("keeps the newest 35, the first of each of 12 months, running ones and recent failures", () => {
    const list = [
      backup("running", 0, "running"),
      ...Array.from({ length: 40 }, (_, i) => backup(`d${i}`, i)),
      backup("failed-new", 3, "failed"),
      backup("failed-old", 60, "failed"),
      backup("sep-1", 91),
      backup("sep-2", 80),
      backup("two-years", 700),
    ].sort((a, b) => b.startedAt - a.startedAt);
    const keep = backupsToKeep(list, now);
    expect(keep.has("running")).toBe(true);
    for (let i = 0; i < 35; i++) expect(keep.has(`d${i}`)).toBe(true);
    // d35 is inside the 35-day window; d39 is October's first; d36–d38 have no reason to stay.
    expect(keep.has("d35")).toBe(true);
    expect(keep.has("d39")).toBe(true);
    expect(keep.has("d37")).toBe(false);
    expect(keep.has("failed-new")).toBe(true);
    expect(keep.has("failed-old")).toBe(false);
    expect(keep.has("sep-1")).toBe(true);
    expect(keep.has("sep-2")).toBe(false);
    expect(keep.has("two-years")).toBe(false);
  });

  it("deletes what it doesn't keep, pieces first, and fails stalled backups", async () => {
    await clearBackups();
    const insert = (id: string, status: string, startedAt: number, updatedAt = startedAt) =>
      env.DB.prepare(
        "insert into backup (id, status, \"trigger\", started_at, updated_at, finished_at, pieces) values (?, ?, 'schedule', ?, ?, ?, 2)",
      )
        .bind(id, status, startedAt, updatedAt, status === "running" ? null : startedAt)
        .run();
    const real = Date.now();
    await insert("old-failed", "failed", real - 60 * DAY);
    await insert("stuck", "running", real - 1 * DAY);
    // A recorded piece and one a failed step left behind: both go.
    for (const k of ["00000-aaaa.sql.gz", "00001-bbbb.sql.gz"]) {
      await env.BACKUPS.put(`${backupPrefix("old-failed")}${k}`, new Uint8Array([1]));
    }
    const result = await backupRetention(env, real);
    expect(result).toEqual({ stalled: 1, deleted: 1 });
    expect(await getBackup(env.DB, "old-failed")).toBeNull();
    expect((await env.BACKUPS.list({ prefix: backupPrefix("old-failed") })).objects).toEqual([]);
    expect(await getBackup(env.DB, "stuck")).toMatchObject({
      status: "failed",
      error: "The backup stopped making progress.",
    });
  });
});

describe("expired sign-in rows (User Story 5)", () => {
  it("deletes expired sessions, verification codes and old lockout counters only", async () => {
    const user = await createUser();
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `insert into "session" (id, "expiresAt", token, "createdAt", "updatedAt", "userId") values ('s-old', ?, 'tok-old', ?, ?, ?), ('s-live', ?, 'tok-live', ?, ?, ?)`,
      ).bind(
        iso(now - 1000),
        iso(now),
        iso(now),
        user.id,
        iso(now + 1e6),
        iso(now),
        iso(now),
        user.id,
      ),
      env.DB.prepare(
        `insert into verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") values ('v-old', 'i', 'x', ?, ?, ?), ('v-live', 'i', 'y', ?, ?, ?)`,
      ).bind(iso(now - 1000), iso(now), iso(now), iso(now + 1e6), iso(now), iso(now)),
      env.DB.prepare(
        "insert into login_attempt (email_lower, ip, failures, window_started_at, locked_until) values ('old@x.test', '1', 1, ?, null), ('locked@x.test', '1', 5, ?, ?), ('new@x.test', '1', 1, ?, null)",
      ).bind(now - 2 * 86_400_000, now - 2 * 86_400_000, now + 60_000, now - 1000),
    ]);
    const purged = await purgeExpiredAuth(env.DB, now);
    expect(purged.sessions).toBeGreaterThanOrEqual(1);
    expect(purged.verifications).toBeGreaterThanOrEqual(1);
    const ids = async (sql: string) =>
      (await env.DB.prepare(sql).all<{ id: string }>()).results.map((r) => r.id);
    expect(await ids(`select id from "session" where id in ('s-old', 's-live')`)).toEqual([
      "s-live",
    ]);
    expect(await ids("select id from verification where id in ('v-old', 'v-live')")).toEqual([
      "v-live",
    ]);
    expect(
      (await ids("select email_lower as id from login_attempt order by email_lower")).filter((e) =>
        e.endsWith("@x.test"),
      ),
    ).toEqual(["locked@x.test", "new@x.test"]);
  });
});
