import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, auditInsert, writeAudit } from "../../src/repositories/audit";
import { getDb } from "../../src/repositories/db";

const actor = { userId: "u1", name: "Ana", email: "ana@acme.com" };

describe("audit writer", () => {
  it("accepts every action in the closed list (matches the migration's CHECK)", async () => {
    for (const action of AUDIT_ACTIONS) {
      await writeAudit(env.DB, { action, actor, target: { type: "user", id: "u2" } });
    }
    const { n } = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .executeTakeFirstOrThrow();
    expect(n).toBe(AUDIT_ACTIONS.length);
  });

  it("rejects actions outside the list", async () => {
    await expect(
      // @ts-expect-error: not an audit action
      writeAudit(env.DB, { action: "user.deleted", actor, target: { type: "user" } }),
    ).rejects.toThrow();
  });

  it("stores actor and target snapshots, and null actor for system actions", async () => {
    await writeAudit(env.DB, {
      action: "member.added",
      actor: null,
      target: { type: "member", id: "m1", snapshot: { name: "Bo" } },
      workspaceId: "w1",
      details: { via: "auto_join" },
    });
    const row = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .selectAll()
      .where("target_id", "=", "m1")
      .executeTakeFirstOrThrow();
    expect(row.actor_user_id).toBeNull();
    expect(JSON.parse(row.target_snapshot)).toEqual({ name: "Bo" });
    expect(row.workspace_id).toBe("w1");
    expect(JSON.parse(row.details)).toEqual({ via: "auto_join" });
  });

  it("can join a batch with the change it records", async () => {
    const db = getDb(env.DB);
    await db.batch([
      db.k.updateTable("deployment_settings").set({ updated_at: 7 }).where("id", "=", 1),
      auditInsert(env.DB, {
        action: "settings.domains_changed",
        actor,
        target: { type: "settings" },
      }),
    ]);
    const row = await db.k
      .selectFrom("audit_log_entry")
      .select("action")
      .where("action", "=", "settings.domains_changed")
      .executeTakeFirst();
    expect(row?.action).toBe("settings.domains_changed");
  });
});

describe("auditWhenChanged", () => {
  it("writes only when the previous statement in the batch changed a row", async () => {
    const { auditWhenChanged } = await import("../../src/repositories/audit");
    const db = getDb(env.DB);
    const entry = (id: string) => ({
      action: "member.removed" as const,
      actor,
      target: { type: "member" as const, id },
    });
    await db.batch([
      db.k.updateTable("deployment_settings").set({ updated_at: 9 }).where("id", "=", 999),
      auditWhenChanged(env.DB, entry("none")),
    ]);
    await db.batch([
      db.k.updateTable("deployment_settings").set({ updated_at: 9 }).where("id", "=", 1),
      auditWhenChanged(env.DB, entry("one")),
    ]);
    const rows = await db.k
      .selectFrom("audit_log_entry")
      .select("target_id")
      .where("target_id", "in", ["none", "one"])
      .execute();
    expect(rows.map((r) => r.target_id)).toEqual(["one"]);
  });
});
