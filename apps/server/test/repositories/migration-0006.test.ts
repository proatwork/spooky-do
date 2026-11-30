/**
 * Feature 007 migration (data-model.md, research R13): the audit rebuild keeps every row and
 * index, the new tables' CHECKs hold, and existing people start with daily digests. Every test
 * file starts fully migrated, so the rebuild is re-run here on rows written before it.
 */

import { env } from "cloudflare:workers";
import {
  DELIVERY_KINDS,
  DELIVERY_STATUSES,
  DIGEST_FREQUENCIES,
  EMAIL_PROVIDERS,
  EMAIL_SETTING_TYPES,
} from "@ppm/shared";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0006_email.sql?raw";
import { newId } from "../../src/lib/ids";
import { AUDIT_ACTIONS } from "../../src/repositories/audit";
import { createUser } from "../support/fixtures";

function statements(sql: string): string[] {
  // Comments go first: they may contain semicolons.
  const code = sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  return code
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The audit rebuild: everything from its heading to the end. */
function auditRebuild(): string[] {
  return statements(migration.slice(migration.indexOf("-- [OWN] audit_log_entry")));
}

/** The values a CHECK `in (…)` list allows, read from the live schema. */
async function checkList(table: string, column: string): Promise<string[]> {
  const row = await env.DB.prepare(
    "select sql from sqlite_master where type = 'table' and name = ?",
  )
    .bind(table)
    .first<{ sql: string }>();
  const quoted = column.startsWith('"') ? column : `\\b${column}`;
  const m = new RegExp(`${quoted}"?\\s+in\\s*\\(([^)]*)\\)`).exec(row?.sql ?? "");
  return [...(m?.[1] ?? "").matchAll(/'([^']+)'/g)].map((x) => x[1] as string);
}

async function setupRow(userId: string, over: Record<string, unknown> = {}) {
  const now = Date.now();
  const row = {
    id: 1,
    provider: "resend",
    api_key_enc: "$ba$x",
    from_name: "PPM",
    from_address: "digest@example.com",
    app_url: "https://pm.example.com",
    enabled: 0,
    credentials_updated_at: now,
    last_test_at: null,
    last_test_ok: null,
    updated_at: now,
    updated_by: userId,
    ...over,
  };
  const cols = Object.keys(row);
  return env.DB.prepare(
    `insert into email_setup (${cols.join(", ")}) values (${cols.map(() => "?").join(", ")})`,
  )
    .bind(...Object.values(row))
    .run();
}

describe("0006_email.sql", () => {
  it("rebuilds the audit log with every row and index, and accepts the email actions", async () => {
    const insert = (action: string, target = "user") =>
      env.DB.prepare(
        "insert into audit_log_entry (id, at, actor_snapshot, action, target_type) values (?, ?, '{}', ?, ?)",
      ).bind(newId(), Date.now(), action, target);
    await env.DB.batch([insert("deployment.claimed"), insert("provider.tested", "provider")]);
    const before = await env.DB.prepare("select count(*) as n from audit_log_entry").first<{
      n: number;
    }>();

    await env.DB.batch(auditRebuild().map((s) => env.DB.prepare(s)));

    const after = await env.DB.prepare("select count(*) as n from audit_log_entry").first<{
      n: number;
    }>();
    expect(after?.n).toBe(before?.n);
    const { results: indexes } = await env.DB.prepare(
      "select name from sqlite_master where type = 'index' and tbl_name = 'audit_log_entry' and sql is not null order by name",
    ).all<{ name: string }>();
    expect(indexes.map((i) => i.name)).toEqual([
      "audit_log_entry_at_idx",
      "audit_log_entry_workspace_at_idx",
    ]);
    await insert("email.setup_changed", "email").run();
    await expect(insert("email.sent", "email").run()).rejects.toThrow(/CHECK constraint failed/);
    // Every action up to 007's; later migrations rebuild the table again (0007 owns the full list).
    const through007 = AUDIT_ACTIONS.slice(0, AUDIT_ACTIONS.indexOf("email.disabled") + 1);
    expect(new Set(await checkList("audit_log_entry", "action"))).toEqual(new Set(through007));
  });

  it("allows email on only after a passing test newer than the last credential change", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    const now = Date.now();
    await expect(setupRow(admin.id, { enabled: 1 })).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      setupRow(admin.id, { enabled: 1, last_test_ok: 1, last_test_at: now - 1000 }),
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      setupRow(admin.id, { enabled: 1, last_test_ok: 0, last_test_at: now + 1000 }),
    ).rejects.toThrow(/CHECK constraint failed/);
    await setupRow(admin.id, { enabled: 1, last_test_ok: 1, last_test_at: now + 1000 });
    await expect(setupRow(admin.id, { id: 2 })).rejects.toThrow(/CHECK constraint failed/);
    await expect(setupRow(admin.id)).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
    await env.DB.prepare("delete from email_setup").run();
    for (const bad of [
      { provider: "smtp" },
      { api_key_enc: "plain" },
      { from_address: "Digest@Example.com" },
      { app_url: "ftp://pm.example.com" },
      { from_name: "" },
    ]) {
      await expect(setupRow(admin.id, bad), JSON.stringify(bad)).rejects.toThrow(
        /CHECK constraint failed/,
      );
    }
  });

  it("keeps at most one digest per person and period, but any number of tests", async () => {
    const user = await createUser();
    const now = Date.now();
    const digest = () =>
      env.DB.prepare(
        "insert into email_delivery (id, user_id, recipient, kind, period_key, period_start, period_end, status, created_at, updated_at) values (?, ?, 'a@b.c', 'digest', 'daily:2026-11-30', 0, 1, 'pending', ?, ?)",
      )
        .bind(newId(), user.id, now, now)
        .run();
    const test = () =>
      env.DB.prepare(
        "insert into email_delivery (id, user_id, recipient, kind, status, created_at, updated_at) values (?, ?, 'a@b.c', 'test', 'sent', ?, ?)",
      )
        .bind(newId(), user.id, now, now)
        .run();
    await digest();
    await expect(digest()).rejects.toThrow(/UNIQUE/);
    await test();
    await test();
    await expect(
      env.DB.prepare(
        "insert into email_delivery (id, user_id, recipient, kind, status, created_at, updated_at) values (?, ?, 'a@b.c', 'digest', 'pending', ?, ?)",
      )
        .bind(newId(), user.id, now, now)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      env.DB.prepare(
        "insert into email_delivery (id, recipient, kind, status, attempts, created_at, updated_at) values (?, 'a@b.c', 'test', 'sent', -1, ?, ?)",
      )
        .bind(newId(), now, now)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it("starts everyone on daily digests with no time zone or due time yet", async () => {
    const user = await createUser();
    const row = await env.DB.prepare(
      'select "digestFrequency" as f, "timeZone" as z, "digestDueAt" as d from "user" where id = ?',
    )
      .bind(user.id)
      .first();
    expect(row).toEqual({ f: "daily", z: null, d: null });
    await expect(
      env.DB.prepare(`update "user" set "digestFrequency" = 'hourly' where id = ?`)
        .bind(user.id)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it("lists the same values in its CHECKs as the shared constants", async () => {
    expect(await checkList("email_setup", "provider")).toEqual([...EMAIL_PROVIDERS]);
    expect(await checkList("notification_email_setting", "type")).toEqual([...EMAIL_SETTING_TYPES]);
    expect(await checkList("email_delivery", "kind")).toEqual([...DELIVERY_KINDS]);
    expect(await checkList("email_delivery", "status")).toEqual([...DELIVERY_STATUSES]);
    expect(await checkList("user", '"digestFrequency"')).toEqual([...DIGEST_FREQUENCIES]);
  });
});
