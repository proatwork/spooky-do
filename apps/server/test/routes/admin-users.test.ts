import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  call,
  callWith,
  json,
  nextIp,
  PASSWORD,
  req,
  signedInUser,
  signIn,
  signInRequest,
} from "../support/fixtures";
import { openLive } from "../support/live";
import { countingD1, expectBudget } from "../support/query-budget";

async function actions(targetId: string) {
  return (
    await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select("action")
      .where("target_id", "=", targetId)
      .execute()
  ).map((r) => r.action);
}

describe("deployment admin oversight (User Story 8)", () => {
  it("deactivates: ends every session, pushes ACCOUNT_DEACTIVATED, blocks sign-in; reactivates", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    await signIn(u.email);
    const live = await openLive(u.cookie);
    const res = await call(
      req(`/api/admin/users/${u.id}/deactivate`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect(await json(res)).toEqual({ sessionsEnded: 2 });
    expect(await live.next()).toMatchObject({ type: "ACCOUNT_DEACTIVATED" });
    expect((await call(req("/api/me", { cookie: u.cookie }))).status).toBe(401);
    expect((await json(await call(signInRequest(u.email, PASSWORD, nextIp())))).code).toBe(
      "ACCOUNT_DEACTIVATED",
    );
    expect(
      (
        await call(
          req(`/api/admin/users/${u.id}/reactivate`, {
            method: "POST",
            cookie: da.cookie,
            body: {},
          }),
        )
      ).status,
    ).toBe(204);
    expect((await call(signInRequest(u.email, PASSWORD, nextIp()))).status).toBe(200);
    expect(await actions(u.id)).toEqual(
      expect.arrayContaining(["user.deactivated", "user.reactivated"]),
    );
  });

  it("ends sessions on demand", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    const res = await call(
      req(`/api/admin/users/${u.id}/sessions/revoke`, {
        method: "POST",
        cookie: da.cookie,
        body: {},
      }),
    );
    expect(await json(res)).toEqual({ sessionsEnded: 1 });
    expect((await call(req("/api/me", { cookie: u.cookie }))).status).toBe(401);
    expect(await actions(u.id)).toContain("user.sessions_ended");
  });

  it("grants and revokes deployment admin, but never the last one (FR-015)", async () => {
    // One file, one database: earlier tests created deployment admins, so start from known state.
    await getDb(env.DB).k.updateTable("user").set({ role: "user" }).execute();
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    expect(
      (
        await call(
          req(`/api/admin/deployment-admins/${u.id}`, { method: "PUT", cookie: da.cookie }),
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await call(
          req(`/api/admin/deployment-admins/${u.id}`, { method: "DELETE", cookie: da.cookie }),
        )
      ).status,
    ).toBe(204);
    const last = await call(
      req(`/api/admin/deployment-admins/${da.id}`, { method: "DELETE", cookie: da.cookie }),
    );
    expect((await json(last)).code).toBe("LAST_DEPLOYMENT_ADMIN");
    const deact = await call(
      req(`/api/admin/users/${da.id}/deactivate`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect((await json(deact)).code).toBe("LAST_DEPLOYMENT_ADMIN");
    expect(await actions(u.id)).toEqual(
      expect.arrayContaining(["deployment_admin.granted", "deployment_admin.revoked"]),
    );
    expect(await actions(da.id)).not.toContain("user.deactivated");
  });

  it("has no way to delete a user (FR-023a)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    expect(
      (await call(req(`/api/admin/users/${u.id}`, { method: "DELETE", cookie: da.cookie }))).status,
    ).toBe(404);
    expect(
      (
        await call(
          req("/api/auth/admin/remove-user", {
            method: "POST",
            cookie: da.cookie,
            body: { userId: u.id },
          }),
        )
      ).status,
    ).toBe(404);
  });

  it("stays within its query budgets (deactivate 4, revoke 3)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    const v = await signedInUser();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 4, () =>
      callWith(
        req(`/api/admin/users/${u.id}/deactivate`, { method: "POST", cookie: da.cookie, body: {} }),
        { DB: counter.db },
      ),
    );
    await expectBudget(counter, 3, () =>
      callWith(
        req(`/api/admin/users/${v.id}/sessions/revoke`, {
          method: "POST",
          cookie: da.cookie,
          body: {},
        }),
        { DB: counter.db },
      ),
    );
  });
});
