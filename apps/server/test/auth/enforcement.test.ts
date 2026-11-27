import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  createInvitationRow,
  createUser,
  createWorkspace,
  json,
  nextIp,
  PASSWORD,
  req,
  setDomains,
  signedInUser,
  signInRequest,
} from "../support/fixtures";
import { completeOAuth, configureProvider, mockTokenEndpoint } from "../support/oauth";

afterEach(async () => {
  vi.restoreAllMocks();
  await setDomains(["acme.com"], false);
});

describe("Require company email domains (FR-021a)", () => {
  it("blocks password sign-in for outside accounts, with the domain list in the message", async () => {
    const outside = await createUser({ email: "solo@gmail.com" });
    const inside = await createUser({ email: "team@acme.com" });
    await setDomains(["acme.com"], true);
    const res = await call(signInRequest(outside.email, PASSWORD, nextIp()));
    expect(res.status).toBe(422);
    expect(await json(res)).toMatchObject({
      code: "DOMAIN_NOT_ALLOWED",
      message: "Only @acme.com accounts can sign in here. Contact your administrator.",
    });
    expect((await call(signInRequest(inside.email, PASSWORD, nextIp()))).status).toBe(200);
  });

  it("blocks company-domain accounts whose email isn't verified", async () => {
    const u = await createUser({ email: "claimed@acme.com", emailVerified: false });
    await setDomains(["acme.com"], true);
    expect((await json(await call(signInRequest(u.email, PASSWORD, nextIp())))).code).toBe(
      "DOMAIN_NOT_ALLOWED",
    );
  });

  it("restores access when turned off", async () => {
    const outside = await createUser({ email: "back@gmail.com" });
    await setDomains(["acme.com"], true);
    expect((await call(signInRequest(outside.email, PASSWORD, nextIp()))).status).toBe(422);
    await setDomains(["acme.com"], false);
    expect((await call(signInRequest(outside.email, PASSWORD, nextIp()))).status).toBe(200);
  });

  it("refuses invitations to outside emails", async () => {
    const w = await createWorkspace();
    const admin = await signedInUser({ email: "adm@acme.com" });
    await addMember(w.id, admin.id, "admin");
    await setDomains(["acme.com"], true);
    const res = await call(
      req(`/api/workspaces/${w.id}/invitations`, {
        method: "POST",
        cookie: admin.cookie,
        body: { email: "x@gmail.com", role: "member" },
      }),
    );
    expect(res.status).toBe(422);
    expect((await json(res)).code).toBe("DOMAIN_NOT_ALLOWED");
    const ok = await call(
      req(`/api/workspaces/${w.id}/invitations`, {
        method: "POST",
        cookie: admin.cookie,
        body: { email: "y@acme.com", role: "member" },
      }),
    );
    expect(ok.status).toBe(201);
  });

  it("refuses accepting an invitation with an unverified or outside provider email, and creates no account", async () => {
    const admin = await createUser({ role: "deployment_admin", email: "root@acme.com" });
    await configureProvider("google", { adminId: admin.id });
    const w = await createWorkspace();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "invitee@acme.com",
    });
    await setDomains(["acme.com"], true);
    mockTokenEndpoint("google", {
      sub: "g-out",
      email: "forwarded@gmail.com",
      email_verified: true,
      name: "Fwd",
    });
    const start = await call(
      req(`/api/invitations/${id}/accept/social`, { method: "POST", body: { provider: "google" } }),
    );
    const { res } = await completeOAuth(start, "google");
    expect(res.headers.get("location")).toBe(
      `/invitation/${id}?error=DOMAIN_NOT_ALLOWED&domains=%40acme.com`,
    );
    expect(
      await getDb(env.DB)
        .k.selectFrom("user")
        .select("id")
        .where("email", "=", "forwarded@gmail.com")
        .execute(),
    ).toEqual([]);
  });

  it("still lets the invited company email register with a password", async () => {
    const admin = await createUser({ role: "deployment_admin", email: "boss2@acme.com" });
    const w = await createWorkspace();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "new.hire@acme.com",
    });
    await setDomains(["acme.com"], true);
    const res = await call(
      req(`/api/invitations/${id}/accept`, {
        method: "POST",
        body: { name: "New Hire", password: "a long enough password" },
      }),
    );
    expect(res.status).toBe(201);
  });
});
