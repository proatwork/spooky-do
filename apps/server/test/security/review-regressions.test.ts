/** Regression tests for the server review findings (one per finding). */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditAction } from "../../src/repositories/audit";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  createInvitationRow,
  createUser,
  createWorkspace,
  json,
  ORIGIN,
  req,
  setDomains,
  signedInUser,
  signIn,
} from "../support/fixtures";
import { openLive } from "../support/live";
import { completeOAuth, configureProvider, mockTokenEndpoint, startSignIn } from "../support/oauth";

afterEach(async () => {
  vi.restoreAllMocks();
  await setDomains([], false);
});

async function audits(action: AuditAction) {
  return getDb(env.DB)
    .k.selectFrom("audit_log_entry")
    .select("id")
    .where("action", "=", action)
    .execute();
}

describe("review regressions", () => {
  it("a refused enable writes no audit entry and no config_version bump", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    await call(
      req("/api/admin/providers/microsoft", {
        method: "PUT",
        cookie: da.cookie,
        body: { clientId: "m", clientSecret: "s" },
      }),
    );
    const v0 = (
      await getDb(env.DB)
        .k.selectFrom("deployment_settings")
        .select("config_version")
        .executeTakeFirstOrThrow()
    ).config_version;
    const before = (await audits("provider.enabled")).length;
    const res = await call(
      req("/api/admin/providers/microsoft/enable", { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect((await json(res)).code).toBe("TEST_REQUIRED");
    expect((await audits("provider.enabled")).length).toBe(before);
    const v1 = (
      await getDb(env.DB)
        .k.selectFrom("deployment_settings")
        .select("config_version")
        .executeTakeFirstOrThrow()
    ).config_version;
    expect(v1).toBe(v0);
  });

  it("a password change pushes SESSIONS_ENDED to the person's other devices", async () => {
    const u = await signedInUser();
    const other = await signIn(u.email);
    const otherLive = await openLive(other);
    const res = await call(
      req("/api/me/password", {
        method: "POST",
        cookie: u.cookie,
        body: { currentPassword: "correct horse battery", newPassword: "a brand new passphrase" },
      }),
    );
    expect(res.status).toBe(204);
    expect(await otherLive.next()).toMatchObject({ type: "SESSIONS_ENDED", bySelf: true });
  });

  it("archiving doesn't notify the acting session", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const w = await createWorkspace();
    await addMember(w.id, da.id, "admin");
    const live = await openLive(da.cookie);
    await call(
      req(`/api/workspaces/${w.id}/archive`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    await new Promise((r) => setTimeout(r, 200));
    expect(live.messages).toEqual([]);
  });

  it("resend refuses an outside email once enforcement is on", async () => {
    const da = await signedInUser({ role: "deployment_admin", email: "lead@acme.com" });
    const w = await createWorkspace();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: da.id,
      email: "out@gmail.com",
    });
    await setDomains(["acme.com"], true);
    const res = await call(
      req(`/api/invitations/${id}/resend`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect((await json(res)).code).toBe("DOMAIN_NOT_ALLOWED");
  });

  it("refuses enforcement that would lock out every deployment admin", async () => {
    await getDb(env.DB).k.updateTable("user").set({ role: "user" }).execute();
    const da = await signedInUser({ role: "deployment_admin", email: "only.admin@gmail.com" });
    const res = await call(
      req("/api/admin/settings/domains", {
        method: "PUT",
        cookie: da.cookie,
        body: { companyDomains: ["acme.com"], requireCompanyDomains: true, confirm: true },
      }),
    );
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("WOULD_LOCK_OUT_ADMINS");
  });

  it("lists a deployment admin as Admin even where they hold a viewer member row", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const w = await createWorkspace();
    await addMember(w.id, da.id, "viewer");
    const me = await json<{ workspaces: { id: string; role: string }[] }>(
      await call(req("/api/me", { cookie: da.cookie })),
    );
    expect(me.workspaces.find((x) => x.id === w.id)?.role).toBe("admin");
  });

  it("a forwarded link used by two new people creates one account, not an orphan", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const w = await createWorkspace();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "invited@acme.com",
    });
    const startA = await call(
      req(`/api/invitations/${id}/accept/social`, { method: "POST", body: { provider: "google" } }),
    );
    const startB = await call(
      req(`/api/invitations/${id}/accept/social`, { method: "POST", body: { provider: "google" } }),
    );
    mockTokenEndpoint("google", {
      sub: "g-a",
      email: "first@gmail.com",
      email_verified: true,
      name: "First",
    });
    const a = await completeOAuth(startA, "google");
    vi.restoreAllMocks();
    mockTokenEndpoint("google", {
      sub: "g-b",
      email: "second@gmail.com",
      email_verified: true,
      name: "Second",
    });
    const b = await completeOAuth(startB, "google");
    expect(a.res.headers.get("location")).toBe(`/workspace/${w.id}`);
    expect(b.res.headers.get("location")).toBe(`/invitation/${id}?error=NO_ACCESS`);
    const created = await getDb(env.DB)
      .k.selectFrom("user")
      .select("email")
      .where("email", "in", ["first@gmail.com", "second@gmail.com"])
      .execute();
    expect(created.map((u) => u.email)).toEqual(["first@gmail.com"]);
  });

  it("refuses ID-token social sign-in", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const res = await startSignIn("google", { idToken: { token: "x" } });
    expect(res.status).toBe(422);
    expect((await json(res)).code).toBe("VALIDATION_FAILED");
  });

  it("rate-limits setup-code guesses tightly", { timeout: 30_000 }, async () => {
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) {
      const res = await call(
        new Request(`${ORIGIN}/api/setup/claim`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: ORIGIN,
            "cf-connecting-ip": "203.0.113.50",
          },
          body: JSON.stringify({
            code: `guess-${i}`,
            name: "X",
            email: "x@acme.com",
            password: "correct horse battery",
          }),
        }),
      );
      limited = res.status === 429;
    }
    expect(limited).toBe(true);
  });
});
