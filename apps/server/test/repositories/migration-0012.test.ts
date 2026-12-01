/**
 * Feature 015 migrations (data-model.md): 0012 adds `backup` with one running backup at most (the
 * partial unique index behind FR-001) and rebuilds the audit log with every row for the backup
 * actions; 0013 adds the pieces' keys.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0012_backups.sql?raw";
import { newId } from "../../src/lib/ids";

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

const audit = (action: string, target: string) =>
  env.DB.prepare(
    "insert into audit_log_entry (id, at, actor_snapshot, action, target_type) values (?, 0, '{}', ?, ?)",
  ).bind(newId(), action, target);

const backup = (status: string, finishedAt: number | null) =>
  env.DB.prepare(
    "insert into backup (id, status, \"trigger\", started_at, updated_at, finished_at) values (?, ?, 'schedule', 0, 0, ?)",
  ).bind(newId(), status, finishedAt);

describe("0012_backups.sql and 0013_backup_pieces.sql", () => {
  it("rebuilds the audit log with every row and accepts the backup actions", async () => {
    await env.DB.batch([
      audit("project.public_link_enabled", "project"),
      audit("plugin.disabled", "plugin"),
    ]);
    const count = async () =>
      (await env.DB.prepare("select count(*) as n from audit_log_entry").first<{ n: number }>())?.n;
    const before = await count();
    const rebuild = statements(migration.slice(migration.indexOf("-- [OWN] audit_log_entry")));
    await env.DB.batch(rebuild.map((s) => env.DB.prepare(s)));
    expect(await count()).toBe(before);
    await audit("backup.started", "backup").run();
    await audit("backup.downloaded", "backup").run();
    await expect(audit("backup.exploded", "backup").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
  });

  it("allows one running backup, ties finishing to status, and starts with no pieces", async () => {
    await env.DB.prepare("delete from backup").run();
    await backup("running", null).run();
    await expect(backup("running", null).run()).rejects.toThrow(/UNIQUE constraint failed/);
    await backup("complete", 1).run();
    await backup("failed", 1).run();
    await expect(backup("complete", null).run()).rejects.toThrow(/CHECK constraint failed/);
    await expect(backup("running", 1).run()).rejects.toThrow(/CHECK constraint failed/);
    const keys = await env.DB.prepare("select distinct piece_keys as k from backup").all<{
      k: string;
    }>();
    expect(keys.results).toEqual([{ k: "[]" }]);
  });
});
