import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { SESSION_EXPIRES_IN_SECONDS } from "../../src/auth/options";
import { getDb } from "../../src/repositories/db";
import {
  call,
  callWith,
  createUser,
  json,
  nextIp,
  ORIGIN,
  PASSWORD,
  req,
  signIn,
  signInRequest,
} from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

/** Feature 001's 4, plus feature 013's 2 back-channel logout lookups by the OAuth provider. */
const SIGN_OUT_BUDGET = 6;

describe("email sign-in (User Story 2)", () => {
  it("gives the same generic error for a wrong password and an unknown email (FR-008)", async () => {
    const u = await createUser();
    const wrong = await call(signInRequest(u.email, "not the password at all", nextIp()));
    const unknown = await call(
      signInRequest("ghost@acme.com", "not the password at all", nextIp()),
    );
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    const expected = { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." };
    expect(await json(wrong)).toEqual(expected);
    expect(await json(unknown)).toEqual(expected);
  });

  it("refuses deactivated accounts with ACCOUNT_DEACTIVATED", async () => {
    const u = await createUser();
    await getDb(env.DB).k.updateTable("user").set({ banned: 1 }).where("id", "=", u.id).execute();
    const res = await call(signInRequest(u.email, PASSWORD, nextIp()));
    expect(res.status).toBe(403);
    expect(await json(res)).toEqual({
      code: "ACCOUNT_DEACTIVATED",
      message: "Your account is deactivated. Contact your administrator.",
    });
  });

  it("creates a 30-day session that survives restarts (a persistent cookie)", async () => {
    const u = await createUser();
    const res = await call(signInRequest(u.email, PASSWORD, nextIp()));
    const cookie = res.headers.getSetCookie().find((c) => c.includes("session_token=")) ?? "";
    expect(cookie).toMatch(/Max-Age=\d+/i);
    const session = await getDb(env.DB)
      .k.selectFrom("session")
      .selectAll()
      .where("userId", "=", u.id)
      .executeTakeFirstOrThrow();
    const lifetimeMs = Date.parse(session.expiresAt) - Date.parse(session.createdAt);
    expect(Math.round(lifetimeMs / 1000)).toBeGreaterThanOrEqual(SESSION_EXPIRES_IN_SECONDS - 5);
  });

  it("signs out only the current session", async () => {
    const u = await createUser();
    const a = await signIn(u.email);
    const b = await signIn(u.email);
    const out = await call(req("/api/auth/sign-out", { method: "POST", cookie: a, body: {} }));
    expect(out.status).toBe(200);
    expect((await call(req("/api/me", { cookie: a }))).status).toBe(401);
    expect((await call(req("/api/me", { cookie: b }))).status).toBe(200);
  });

  it("stays within its query budgets (sign-in 8, sign-out 6, get-session 2)", async () => {
    const u = await createUser();
    const counter = countingD1(env.DB);
    await callWith(req("/api/setup/status"), { DB: counter.db });
    const res = await expectBudget(counter, 8, () =>
      callWith(signInRequest(u.email, PASSWORD, nextIp()), { DB: counter.db }),
    );
    const cookie = (
      res.headers.getSetCookie().find((c) => c.includes("session_token=")) ?? ""
    ).split(";")[0] as string;
    await expectBudget(counter, 2, () =>
      callWith(req("/api/auth/get-session", { cookie }), { DB: counter.db }),
    );
    // Feature 013: the OAuth provider looks up the session's AI-client tokens (2 queries) when a
    // session ends, for back-channel logout (013 plan, Complexity Tracking).
    await expectBudget(counter, SIGN_OUT_BUDGET, () =>
      callWith(
        new Request(`${ORIGIN}/api/auth/sign-out`, {
          method: "POST",
          headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
          body: "{}",
        }),
        { DB: counter.db },
      ),
    );
  });
});

/** wrangler.jsonc `ratelimits` AUTH_RATE_LIMITER limit. */
const AUTH_RATE_LIMIT = 100;

describe("auth flood guard (constitution VII)", () => {
  // The limiter counts in fixed one-minute windows, so a run that crosses a window boundary needs
  // up to twice the limit before it trips.
  it("answers 429 RATE_LIMITED once one address exceeds 100 sign-in attempts a minute", {
    timeout: 30_000,
  }, async () => {
    const ip = "192.0.2.77";
    let limited: Response | undefined;
    for (let i = 0; i < 2 * AUTH_RATE_LIMIT + 2 && !limited; i++) {
      const res = await call(signInRequest(`flood${i}@acme.com`, "whatever password", ip));
      if (res.status === 429) limited = res;
    }
    expect(limited, "never rate limited").toBeDefined();
    expect((await json(limited as Response)).code).toBe("RATE_LIMITED");
  });

  it("never limits reading the session, which every page load does", async () => {
    const ip = "192.0.2.78";
    let last: Response | undefined;
    for (let i = 0; i < 120; i++) {
      last = await call(
        new Request(`${ORIGIN}/api/auth/get-session`, { headers: { "cf-connecting-ip": ip } }),
      );
    }
    expect(last?.status).toBe(200);
  });
});
