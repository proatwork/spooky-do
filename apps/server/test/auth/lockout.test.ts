import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { setClock } from "../../src/ports/clock";
import { getDb } from "../../src/repositories/db";
import { LOCKOUT_MS } from "../../src/repositories/login-attempts";
import { call, createUser, json, PASSWORD, signInRequest } from "../support/fixtures";

const WRONG = "definitely the wrong one";
let restore: (() => void) | undefined;
afterEach(() => restore?.());

async function failTimes(email: string, ip: string, n: number) {
  for (let i = 0; i < n; i++) {
    const res = await call(signInRequest(email, WRONG, ip));
    expect(res.status, `attempt ${i + 1}`).toBe(401);
  }
}

describe("sign-in lockout (FR-008, R8)", () => {
  it("blocks the 6th attempt from the same address for 15 minutes, with the wait in the message", async () => {
    const u = await createUser();
    await failTimes(u.email, "198.51.100.1", 5);
    const res = await call(signInRequest(u.email, PASSWORD, "198.51.100.1"));
    expect(res.status).toBe(429);
    const body = await json<{
      code: string;
      message: string;
      details: { retryAfterSeconds: number };
    }>(res);
    expect(body.code).toBe("RATE_LIMITED");
    expect(body.message).toBe("Too many attempts. Try again in 15 minutes.");
    expect(body.details.retryAfterSeconds).toBeGreaterThan(14 * 60);
  });

  it("still lets the same account sign in from another address", async () => {
    const u = await createUser();
    await failTimes(u.email, "198.51.100.2", 5);
    const res = await call(signInRequest(u.email, PASSWORD, "198.51.100.3"));
    expect(res.status).toBe(200);
  });

  it("groups IPv6 addresses by /64", async () => {
    const u = await createUser();
    await failTimes(u.email, "2001:db8:1:1::a", 5);
    const res = await call(signInRequest(u.email, PASSWORD, "2001:db8:1:1::b"));
    expect(res.status).toBe(429);
  });

  it("unlocks after 15 minutes", async () => {
    const u = await createUser();
    await failTimes(u.email, "198.51.100.4", 5);
    const later = Date.now() + LOCKOUT_MS + 1000;
    restore = setClock({ now: () => later });
    const res = await call(signInRequest(u.email, PASSWORD, "198.51.100.4"));
    expect(res.status).toBe(200);
  });

  it("clears the counter on a successful sign-in", async () => {
    const u = await createUser();
    await failTimes(u.email, "198.51.100.5", 4);
    expect((await call(signInRequest(u.email, PASSWORD, "198.51.100.5"))).status).toBe(200);
    const rows = await getDb(env.DB)
      .k.selectFrom("login_attempt")
      .selectAll()
      .where("ip", "=", "198.51.100.5")
      .execute();
    expect(rows).toEqual([]);
  });

  it("counts unknown emails the same way, so the lockout reveals nothing", async () => {
    await failTimes("nobody@acme.com", "198.51.100.6", 5);
    const res = await call(signInRequest("nobody@acme.com", WRONG, "198.51.100.6"));
    expect(res.status).toBe(429);
  });

  it("deletes stale rows on write", async () => {
    const db = getDb(env.DB);
    await db.k
      .insertInto("login_attempt")
      .values({
        email_lower: "old@acme.com",
        ip: "203.0.113.9",
        failures: 2,
        window_started_at: 1,
        locked_until: null,
      })
      .execute();
    await call(signInRequest("someone@acme.com", WRONG, "198.51.100.7"));
    const stale = await db.k
      .selectFrom("login_attempt")
      .selectAll()
      .where("email_lower", "=", "old@acme.com")
      .execute();
    expect(stale).toEqual([]);
  });
});
