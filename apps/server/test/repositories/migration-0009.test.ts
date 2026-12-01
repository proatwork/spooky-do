/**
 * Feature 011 migration (data-model.md): the audit rebuild keeps every row and index and accepts
 * the plugin actions; robots default to off (0010 replaced the live-installation index); one
 * delivery per installation and idempotency key; one run per installation, schedule and minute.
 */

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0009_plugins.sql?raw";
import { newId } from "../../src/lib/ids";
import { AUDIT_ACTIONS } from "../../src/repositories/audit";
import { team } from "../support/projects";

function statements(sql: string): string[] {
  const code = sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  return code
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function auditRebuild(): string[] {
  return statements(migration.slice(migration.indexOf("-- [OWN] audit_log_entry")));
}

async function checkList(table: string, column: string): Promise<string[]> {
  const row = await env.DB.prepare(
    "select sql from sqlite_master where type = 'table' and name = ?",
  )
    .bind(table)
    .first<{ sql: string }>();
  const m = new RegExp(`\\b${column}\\b[^,]*?\\bin\\s*\\(([^)]*)\\)`, "s").exec(row?.sql ?? "");
  return [...(m?.[1] ?? "").matchAll(/'([^']+)'/g)].map((x) => x[1] as string);
}

describe("0009_plugins.sql", () => {
  it("rebuilds the audit log with every row, and accepts the plugin actions", async () => {
    const insert = (action: string, target = "user") =>
      env.DB.prepare(
        "insert into audit_log_entry (id, at, actor_snapshot, action, target_type) values (?, ?, '{}', ?, ?)",
      ).bind(newId(), Date.now(), action, target);
    await env.DB.batch([insert("deployment.claimed"), insert("label.deleted", "label")]);
    const count = async () =>
      (await env.DB.prepare("select count(*) as n from audit_log_entry").first<{ n: number }>())?.n;
    const before = await count();
    await env.DB.batch(auditRebuild().map((s) => env.DB.prepare(s)));
    expect(await count()).toBe(before);
    await insert("plugin.installed", "plugin").run();
    await expect(insert("plugin.exploded", "plugin").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
    // 0010–0012 add the 012, 014 and 015 actions on top of 0009's.
    const addedLater = new Set([
      "plugin.disabled",
      "plugin.enabled",
      "plugin.secret_regenerated",
      "project.public_link_enabled",
      "project.public_link_disabled",
      "project.public_link_replaced",
      "backup.started",
      "backup.downloaded",
      "storage.location_changed",
      "storage.limits_changed",
    ]);
    expect(new Set(await checkList("audit_log_entry", "action"))).toEqual(
      new Set(AUDIT_ACTIONS.filter((a) => !addedLater.has(a))),
    );
  });

  it('keeps people non-robots; 0010 moved "one live installation" into the install batch', async () => {
    const t = await team();
    const row = await env.DB.prepare('select robot from "user" where id = ?')
      .bind(t.member.id)
      .first<{ robot: number }>();
    expect(row?.robot).toBe(0);
    const install = (id: string, uninstalledAt: number | null = null) =>
      env.DB.prepare(
        "insert into plugin_installation (id, workspace_id, plugin_id, robot_user_id, base_url, installed_by, installed_at, updated_at, uninstalled_at) values (?, ?, 'sample', ?, 'https://ppm.test', ?, 0, 0, ?)",
      )
        .bind(id, t.workspaceId, t.member.id, t.admin.id, uninstalledAt)
        .run();
    await install("i1", 1);
    await install("i2");
    // Multi-instance plugins (012 R1): the database no longer refuses a second live one.
    await expect(install("i3")).resolves.toBeTruthy();
  });
});
