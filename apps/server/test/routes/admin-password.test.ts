import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, json, nextIp, req, signedInUser, signInRequest } from "../support/fixtures";
import { openLive } from "../support/live";

const TEMP = "temporary password 1";

describe("admin password reset (User Story 7)", () => {
  it("sets a temporary password, ends all sessions, pushes SESSIONS_ENDED and forces a change", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    const live = await openLive(u.cookie);
    const res = await call(
      req(`/api/admin/users/${u.id}/password`, {
        method: "POST",
        cookie: da.cookie,
        body: { temporaryPassword: TEMP },
      }),
    );
    expect(res.status).toBe(204);
    expect(await live.next()).toMatchObject({ type: "SESSIONS_ENDED", sessionIds: "all" });
    expect((await call(req("/api/me", { cookie: u.cookie }))).status).toBe(401);
    const signIn = await call(signInRequest(u.email, TEMP, nextIp()));
    expect(signIn.status).toBe(200);
    const cookie = (
      signIn.headers.getSetCookie().find((c) => c.includes("session_token=")) ?? ""
    ).split(";")[0] as string;
    const me = await json<{ user: { mustChangePassword: boolean } }>(
      await call(req("/api/me", { cookie })),
    );
    expect(me.user.mustChangePassword).toBe(true);
    const audit = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select("action")
      .where("target_id", "=", u.id)
      .execute();
    expect(audit.map((a) => a.action)).toContain("user.password_reset_by_admin");
  });

  it("rejects short temporary passwords", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    const res = await call(
      req(`/api/admin/users/${u.id}/password`, {
        method: "POST",
        cookie: da.cookie,
        body: { temporaryPassword: "short" },
      }),
    );
    expect((await json(res)).code).toBe("PASSWORD_TOO_SHORT");
  });
});
