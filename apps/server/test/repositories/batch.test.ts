import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { assertBindable } from "../../src/repositories/batch";
import { getDb } from "../../src/repositories/db";
import { countingD1 } from "../support/query-budget";

describe("batch helper", () => {
  it("runs every statement in one round trip", async () => {
    const counter = countingD1(env.DB);
    const db = getDb(counter.db);
    const results = await db.batch([
      db.k.updateTable("deployment_settings").set({ updated_at: 5 }).where("id", "=", 1),
      db.k.selectFrom("deployment_settings").select("updated_at").where("id", "=", 1),
    ]);
    expect(counter.count()).toBe(1);
    expect(results[0]?.changes).toBe(1);
    expect(results[1]?.rows).toEqual([{ updated_at: 5 }]);
  });

  it("is all-or-nothing", async () => {
    const db = getDb(env.DB);
    await expect(
      db.batch([
        db.k.updateTable("deployment_settings").set({ updated_at: 42 }).where("id", "=", 1),
        // Violates CHECK (id = 1).
        db.k.insertInto("deployment_state").values({ id: 2, claim_started_at: 1 }),
      ]),
    ).rejects.toThrow();
    const row = await db.k
      .selectFrom("deployment_settings")
      .select("updated_at")
      .executeTakeFirstOrThrow();
    expect(row.updated_at).not.toBe(42);
  });

  it("refuses values D1 can't bind", () => {
    expect(() => assertBindable([undefined], "q")).toThrow(/undefined/);
    expect(() => assertBindable([10n], "q")).toThrow(/bigint/);
    expect(() => assertBindable([new Date()], "q")).toThrow(/Date/);
    expect(() => assertBindable(["a", 1, null], "q")).not.toThrow();
  });
});
