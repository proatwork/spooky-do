import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { STALE_CLAIM_MS, tryStartClaim } from "../../src/repositories/deployment";
import { call, json, req } from "../support/fixtures";

const body = (email: string) => ({
  code: "test-code-123",
  name: "Racer",
  email,
  password: "correct horse battery",
});

describe("claim guard (R5)", () => {
  it("lets a stale guard be taken over, but not a fresh one", async () => {
    const now = Date.now();
    expect(await tryStartClaim(env.DB, now - STALE_CLAIM_MS - 1)).toBe(true);
    expect(await tryStartClaim(env.DB, now)).toBe(true); // the first guard is stale by now
    expect(await tryStartClaim(env.DB, now + 1000)).toBe(false); // the second one is fresh
    await getDb(env.DB).k.deleteFrom("deployment_state").execute();
  });

  it("releases the guard when user creation fails, so the deployment stays claimable", async () => {
    const db = getDb(env.DB);
    // A name over 100 characters passes nothing: force a DB-level failure instead with a
    // duplicate email that already exists.
    await db.k
      .insertInto("user")
      .values({ id: "u-x", name: "X", email: "dup@acme.com", createdAt: "x", updatedAt: "x" })
      .execute();
    const res = await call(req("/api/setup/claim", { method: "POST", body: body("dup@acme.com") }));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await db.k.selectFrom("deployment_state").selectAll().execute()).toEqual([]);
    await db.k.deleteFrom("user").execute();
  });

  it("lets exactly one of two simultaneous claims succeed", async () => {
    const [a, b] = await Promise.all([
      call(req("/api/setup/claim", { method: "POST", body: body("one@acme.com") })),
      call(req("/api/setup/claim", { method: "POST", body: body("two@acme.com") })),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect((await json(loser)).code).toBe("ALREADY_CLAIMED");
    const users = await getDb(env.DB).k.selectFrom("user").select("role").execute();
    expect(users).toEqual([{ role: "deployment_admin" }]);
  });
});
