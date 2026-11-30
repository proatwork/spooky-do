/**
 * Feature 012 migration (data-model.md): `plugin_delivery` is rebuilt with every row (test = 0,
 * max_attempts = 5), test deliveries have no change event and only they do, the audit log accepts
 * the 012 actions, and installations take the new columns' checks.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0010_webhooks.sql?raw";
import { newId } from "../../src/lib/ids";
import { team } from "../support/projects";

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The `plugin_delivery` rebuild alone, as 0010 runs it. */
function deliveryRebuild(): string[] {
  const start = migration.indexOf("-- [OWN] plugin_delivery");
  const end = migration.indexOf("-- [OWN] audit_log_entry");
  return statements(migration.slice(start, end));
}

async function installation(): Promise<{ id: string; workspaceId: string; changeId: string }> {
  const t = await team();
  const id = newId();
  const changeId = newId();
  await env.DB.batch([
    env.DB.prepare(
      "insert into plugin_installation (id, workspace_id, plugin_id, robot_user_id, base_url, installed_by, installed_at, updated_at) values (?, ?, 'sample', ?, 'https://ppm.test', ?, 0, 0)",
    ).bind(id, t.workspaceId, t.member.id, t.admin.id),
    env.DB.prepare(
      "insert into change_event (id, workspace_id, project_id, subject_type, subject_id, action, actor_id, via, changes, sequence, created_at) values (?, ?, null, 'task', ?, 'task.moved', ?, 'app', '{}', 1, 0)",
    ).bind(changeId, t.workspaceId, changeId, t.member.id),
  ]);
  return { id, workspaceId: t.workspaceId, changeId };
}

const delivery = (installationId: string, changeId: string | null, test: 0 | 1, key = newId()) =>
  env.DB.prepare(
    "insert into plugin_delivery (id, installation_id, change_event_id, event, event_version, idempotency_key, subject_id, sequence, payload, test, next_attempt_at, created_at, updated_at) values (?, ?, ?, 'task.moved', 1, ?, 't1', 1, '{}', ?, 0, 0, 0)",
  ).bind(newId(), installationId, changeId, key, test);

describe("0010_webhooks.sql", () => {
  it("rebuilds plugin_delivery with every row, defaulting to standard retries", async () => {
    const i = await installation();
    await delivery(i.id, i.changeId, 0).run();
    const count = async () =>
      (await env.DB.prepare("select count(*) as n from plugin_delivery").first<{ n: number }>())?.n;
    const before = await count();
    await env.DB.batch(deliveryRebuild().map((s) => env.DB.prepare(s)));
    expect(await count()).toBe(before);
    const row = await env.DB.prepare(
      "select test, max_attempts from plugin_delivery where installation_id = ?",
    )
      .bind(i.id)
      .first();
    expect(row).toEqual({ test: 0, max_attempts: 5 });
  });

  it("lets exactly test deliveries go without a change event", async () => {
    const i = await installation();
    await expect(delivery(i.id, null, 1).run()).resolves.toBeTruthy();
    await expect(delivery(i.id, null, 0).run()).rejects.toThrow(/CHECK constraint failed/);
    await expect(delivery(i.id, i.changeId, 1).run()).rejects.toThrow(/CHECK constraint failed/);
  });

  it("accepts the 012 audit actions and checks the disabled reason", async () => {
    const i = await installation();
    for (const action of ["plugin.disabled", "plugin.enabled", "plugin.secret_regenerated"]) {
      await env.DB.prepare(
        "insert into audit_log_entry (id, at, actor_snapshot, action, target_type) values (?, 0, '{}', ?, 'plugin')",
      )
        .bind(newId(), action)
        .run();
    }
    const disable = (reason: string) =>
      env.DB.prepare(
        "update plugin_installation set disabled_at = 1, disabled_reason = ? where id = ?",
      )
        .bind(reason, i.id)
        .run();
    await expect(disable("failures")).resolves.toBeTruthy();
    await expect(disable("bored")).rejects.toThrow(/CHECK constraint failed/);
  });
});
