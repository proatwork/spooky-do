import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, json, req } from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

const CODE = "test-code-123";
const CLAIM_BUDGET = 14;
const admin = { name: "Ada Admin", email: "Ada@Acme.com", password: "correct horse battery" };

function claim(body: Record<string, unknown>) {
  return req("/api/setup/claim", { method: "POST", body: { ...admin, code: CODE, ...body } });
}

async function userCount() {
  const r = await getDb(env.DB)
    .k.selectFrom("user")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return r.n;
}

// One database per file: these run in order, from unclaimed to claimed.
describe("setup (User Story 1)", () => {
  it("reports no_code when SETUP_CODE isn't set", async () => {
    const res = await callWith(req("/api/setup/status"), { SETUP_CODE: undefined });
    expect(await json(res)).toEqual({ state: "no_code" });
  });

  it("refuses to claim without a setup code configured", async () => {
    const res = await callWith(claim({}), { SETUP_CODE: undefined });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("NO_SETUP_CODE");
  });

  it("reports unclaimed within its query budget (1)", async () => {
    const counter = countingD1(env.DB);
    await callWith(req("/api/setup/status"), { DB: counter.db }); // warm the auth instance
    const res = await expectBudget(counter, 1, () =>
      callWith(req("/api/setup/status"), { DB: counter.db }),
    );
    expect(await json(res)).toEqual({ state: "unclaimed" });
  });

  it("rejects a wrong code and creates no account", async () => {
    const res = await call(claim({ code: "wrong-code" }));
    expect(res.status).toBe(400);
    expect(await json(res)).toEqual({
      code: "SETUP_CODE_INVALID",
      message: "That setup code isn't valid. Check the code you set when deploying.",
    });
    expect(await userCount()).toBe(0);
  });

  it("rejects the old code after the operator sets a new secret (FR-003)", async () => {
    const res = await callWith(claim({}), { SETUP_CODE: "a-brand-new-code" });
    expect((await json(res)).code).toBe("SETUP_CODE_INVALID");
  });

  it("rejects a password shorter than 12 characters", async () => {
    const res = await call(claim({ password: "short" }));
    expect(res.status).toBe(422);
    expect((await json(res)).code).toBe("PASSWORD_TOO_SHORT");
  });

  it("claims: creates a verified deployment admin, signs in and audits", async () => {
    const counter = countingD1(env.DB);
    await callWith(req("/api/setup/status"), { DB: counter.db });
    counter.reset();
    const res = await callWith(claim({}), { DB: counter.db });
    expect(res.status).toBe(201);
    const body = await json<{ user: { email: string } }>(res);
    expect(body.user.email).toBe("ada@acme.com");
    expect(res.headers.getSetCookie().some((c) => c.includes("session_token="))).toBe(true);
    // contracts/http-api.md: 13, measured (better-auth's create-user and sign-in are ~10 of them).
    expect(counter.count()).toBeLessThanOrEqual(CLAIM_BUDGET);

    const db = getDb(env.DB);
    const user = await db.k.selectFrom("user").selectAll().executeTakeFirstOrThrow();
    expect(user).toMatchObject({
      role: "deployment_admin",
      emailVerified: 1,
      email: "ada@acme.com",
    });
    const audit = await db.k.selectFrom("audit_log_entry").selectAll().executeTakeFirstOrThrow();
    expect(audit).toMatchObject({ action: "deployment.claimed", actor_user_id: user.id });
    const state = await db.k.selectFrom("deployment_state").selectAll().executeTakeFirstOrThrow();
    expect(state.claimed_by).toBe(user.id);
  });

  it("reports claimed, and the code no longer works", async () => {
    expect(await json(await call(req("/api/setup/status")))).toEqual({ state: "claimed" });
    const res = await call(claim({ email: "eve@acme.com" }));
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("ALREADY_CLAIMED");
    expect(await userCount()).toBe(1);
  });
});
