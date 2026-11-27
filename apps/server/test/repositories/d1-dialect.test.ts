import { env } from "cloudflare:workers";
import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";

describe("D1 dialect", () => {
  const db = getDb(env.DB);

  it("runs selects and returns rows", async () => {
    const row = await db.k
      .selectFrom("deployment_settings")
      .select(["id", "config_version"])
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ id: 1, config_version: 1 });
  });

  it("reports 0 affected rows as BigInt(0), not undefined", async () => {
    const result = await db.k
      .updateTable("deployment_settings")
      .set({ config_version: 2 })
      .where("id", "=", 999)
      .executeTakeFirst();
    expect(result.numUpdatedRows).toBe(0n);
  });

  it("reports affected rows on a matching update", async () => {
    const result = await db.k
      .updateTable("deployment_settings")
      .set({ updated_at: 1 })
      .where("id", "=", 1)
      .executeTakeFirst();
    expect(result.numUpdatedRows).toBe(1n);
  });

  it("refuses transactions", async () => {
    await expect(db.k.transaction().execute(async () => {})).rejects.toThrow(/no transactions/);
  });

  it("supports raw sql", async () => {
    const { rows } = await sql<{ one: number }>`select 1 as one`.execute(db.k);
    expect(rows).toEqual([{ one: 1 }]);
  });
});
