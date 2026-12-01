/**
 * Feature 014 migration (data-model.md): projects take the public-link columns with a unique token
 * hash, and the audit log is rebuilt with every row to accept the public link actions on projects.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0011_sharing.sql?raw";
import { newId } from "../../src/lib/ids";
import { createProject, team } from "../support/projects";

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function auditRebuild(): string[] {
  return statements(migration.slice(migration.indexOf("-- [OWN] audit_log_entry")));
}

const insert = (action: string, target: string) =>
  env.DB.prepare(
    "insert into audit_log_entry (id, at, actor_snapshot, action, target_type) values (?, 0, '{}', ?, ?)",
  ).bind(newId(), action, target);

describe("0011_sharing.sql", () => {
  it("rebuilds the audit log with every row and accepts the public link actions", async () => {
    await env.DB.batch([
      insert("deployment.claimed", "deployment"),
      insert("plugin.disabled", "plugin"),
    ]);
    const count = async () =>
      (await env.DB.prepare("select count(*) as n from audit_log_entry").first<{ n: number }>())?.n;
    const before = await count();
    await env.DB.batch(auditRebuild().map((s) => env.DB.prepare(s)));
    expect(await count()).toBe(before);
    for (const action of [
      "project.public_link_enabled",
      "project.public_link_disabled",
      "project.public_link_replaced",
    ]) {
      await insert(action, "project").run();
    }
    await expect(insert("project.exploded", "project").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
    await expect(insert("project.public_link_enabled", "planet").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
  });

  it("starts every project with its public link off and refuses a duplicate token hash", async () => {
    const t = await team();
    const a = (await createProject(t)).project;
    const b = (await createProject(t)).project;
    const row = await env.DB.prepare(
      "select public_token_hash, public_token_enc, public_enabled_by, public_enabled_at from project where id = ?",
    )
      .bind(a.id)
      .first();
    expect(row).toEqual({
      public_token_hash: null,
      public_token_enc: null,
      public_enabled_by: null,
      public_enabled_at: null,
    });
    const set = (id: string) =>
      env.DB.prepare("update project set public_token_hash = 'same' where id = ?").bind(id);
    await set(a.id).run();
    await expect(set(b.id).run()).rejects.toThrow(/UNIQUE constraint failed/);
  });
});
