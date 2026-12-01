/**
 * Feature 015 User Story 3 (FR-006, FR-008; contracts "Backups"): deployment admins list backups
 * with the database size, start one (one at a time), and download a complete one as one gzip
 * file. Everyone else is refused. Starts and downloads are audited.
 */
import { env } from "cloudflare:workers";
import { DATABASE_LIMIT_BYTES } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { type BackupJob, pieceKey, runBackupStep } from "../../src/jobs/backups";
import { BACKUP_MARKER } from "../../src/lib/sql-dump";
import { callWith, json, req, signedInUser, type TestUser } from "../support/fixtures";
import { team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

/** The backup queue, kept quiet so backups stay running until a test runs their steps. */
const quiet = { send: async (_: BackupJob) => {} };
const run = (r: Request, extra: Record<string, unknown> = {}) =>
  callWith(r, { BACKUP_QUEUE: quiet, ...extra });

async function finish(id: string) {
  const e = { ...env, BACKUP_QUEUE: quiet } as unknown as Env;
  while ((await runBackupStep(e, id)) === "next") {}
}

async function freshAdmin(): Promise<TestUser> {
  await env.DB.prepare("delete from backup").run();
  return signedInUser({ role: "deployment_admin" });
}

describe("/api/admin/backups", () => {
  it("lists nothing at first, with the database size and its limit", async () => {
    const da = await freshAdmin();
    const res = await run(req("/api/admin/backups", { cookie: da.cookie }));
    expect(res.status).toBe(200);
    const body = await json<{
      backups: unknown[];
      databaseBytes: number;
      databaseLimitBytes: number;
      lastCompleteAt: number | null;
    }>(res);
    expect(body.backups).toEqual([]);
    expect(body.databaseBytes).toBeGreaterThan(0);
    expect(body.databaseLimitBytes).toBe(DATABASE_LIMIT_BYTES);
    expect(body.lastCompleteAt).toBeNull();
  });

  it("starts one backup at a time, audited, and downloads it once complete", async () => {
    const da = await freshAdmin();
    const start = await run(req("/api/admin/backups", { method: "POST", cookie: da.cookie }));
    expect(start.status).toBe(202);
    const { backup } = await json<{ backup: { id: string; status: string; trigger: string } }>(
      start,
    );
    expect(backup).toMatchObject({ status: "running", trigger: "manual" });
    const again = await run(req("/api/admin/backups", { method: "POST", cookie: da.cookie }));
    expect(again.status).toBe(409);
    expect((await json<{ code: string }>(again)).code).toBe("BACKUP_RUNNING");

    const early = await run(req(`/api/admin/backups/${backup.id}/download`, { cookie: da.cookie }));
    expect(early.status).toBe(404);

    await finish(backup.id);
    const res = await run(req(`/api/admin/backups/${backup.id}/download`, { cookie: da.cookie }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/gzip");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="ppm-backup-\d{4}-\d{2}-\d{2}-[A-Za-z0-9]{8}\.sql\.gz"$/,
    );
    // The download is the pieces joined in order: one gzip file of several members (RFC 1952),
    // which gunzip and Node's zlib read whole (scripts/backup-verify.ts is tested on one).
    const downloaded = new Uint8Array(await res.arrayBuffer());
    const done = await json<{ backups: { id: string; pieces: number }[] }>(
      await run(req("/api/admin/backups", { cookie: da.cookie })),
    );
    const pieces = done.backups.find((b) => b.id === backup.id)?.pieces ?? 0;
    const parts: Uint8Array[] = [];
    let text = "";
    for (let i = 0; i < pieces; i++) {
      const object = (await env.BACKUPS.get(pieceKey(backup.id, i))) as R2ObjectBody;
      const bytes = new Uint8Array(await object.arrayBuffer());
      parts.push(bytes);
      text += await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).text();
    }
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      joined.set(p, at);
      at += p.length;
    }
    expect(downloaded).toEqual(joined);
    expect(text.startsWith(`${BACKUP_MARKER} v1 `)).toBe(true);
    expect(text.trimEnd().split("\n").at(-1)?.startsWith(`${BACKUP_MARKER} rows `)).toBe(true);

    const list = await json<{ backups: { id: string; status: string }[]; lastCompleteAt: number }>(
      await run(req("/api/admin/backups", { cookie: da.cookie })),
    );
    expect(list.backups[0]).toMatchObject({ id: backup.id, status: "complete" });
    expect(list.lastCompleteAt).toBeGreaterThan(0);

    const audit = await env.DB.prepare(
      "select action, actor_user_id from audit_log_entry where target_type = 'backup' and target_id = ? order by at, rowid",
    )
      .bind(backup.id)
      .all<{ action: string; actor_user_id: string }>();
    expect(audit.results).toEqual([
      { action: "backup.started", actor_user_id: da.id },
      { action: "backup.downloaded", actor_user_id: da.id },
    ]);
  });

  it("refuses everyone but deployment admins", async () => {
    const t = await team();
    for (const who of [t.admin, t.member]) {
      for (const [method, path] of [
        ["GET", "/api/admin/backups"],
        ["POST", "/api/admin/backups"],
        ["GET", "/api/admin/backups/anything/download"],
      ] as const) {
        const res = await run(req(path, { method, cookie: who.cookie }));
        expect(res.status, `${method} ${path}`).toBe(403);
      }
    }
  });

  it("stays within its query budgets", async () => {
    const da = await freshAdmin();
    const counter = countingD1(env.DB);
    const go = (method: string, path: string) =>
      run(req(path, { method, cookie: da.cookie }), { DB: counter.db });
    await go("GET", "/api/admin/backups");
    await expectBudget(counter, 3, () => go("GET", "/api/admin/backups"));
    const started = await expectBudget(counter, 3, () => go("POST", "/api/admin/backups"));
    const { backup } = await json<{ backup: { id: string } }>(started);
    await finish(backup.id);
    await expectBudget(counter, 2, () => go("GET", `/api/admin/backups/${backup.id}/download`));
  });
});
