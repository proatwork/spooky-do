/**
 * Feature 008 migration 0015 (data-model.md "Rebuilt for CHECKs"): the audit log is rebuilt with
 * every row and accepts the storage actions.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0015_storage_audit.sql?raw";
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

describe("0015_storage_audit.sql", () => {
  it("rebuilds the audit log with every row and accepts the storage actions", async () => {
    await env.DB.batch([audit("backup.started", "backup"), audit("email.tested", "email")]);
    const count = async () =>
      (await env.DB.prepare("select count(*) as n from audit_log_entry").first<{ n: number }>())?.n;
    const before = await count();
    await env.DB.batch(statements(migration).map((s) => env.DB.prepare(s)));
    expect(await count()).toBe(before);
    await audit("storage.location_changed", "deployment").run();
    await audit("storage.limits_changed", "deployment").run();
    await expect(audit("storage.exploded", "deployment").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
  });
});
