import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  call,
  createInvitationRow,
  createUser,
  createWorkspace,
  json,
  req,
} from "../support/fixtures";
import { completeOAuth, configureProvider, mockTokenEndpoint } from "../support/oauth";

afterEach(() => vi.restoreAllMocks());

async function setup(provider: "google" | "microsoft" = "google") {
  const admin = await createUser({ role: "deployment_admin" });
  await configureProvider(provider, { adminId: admin.id });
  const w = await createWorkspace();
  const id = await createInvitationRow({
    workspaceId: w.id,
    inviterId: admin.id,
    email: "invited@acme.com",
    role: "member",
  });
  return { w, id };
}

describe("accepting an invitation with Google or Microsoft (FR-019a)", () => {
  it("returns the provider URL, and the callback creates the account with the provider's name", async () => {
    const { w, id } = await setup();
    const start = await call(
      req(`/api/invitations/${id}/accept/social`, { method: "POST", body: { provider: "google" } }),
    );
    expect(start.status).toBe(200);
    expect((await start.clone().json<{ redirectUrl: string }>()).redirectUrl).toMatch(
      /^https:\/\/accounts\.google\.com\//,
    );
    mockTokenEndpoint("google", {
      sub: "g-x",
      email: "private@gmail.com",
      email_verified: true,
      name: "Pri Vate",
      picture: "https://lh3.example/p.jpg",
    });
    const { res } = await completeOAuth(start, "google");
    expect(res.headers.get("location")).toBe(`/workspace/${w.id}`);
    const user = await getDb(env.DB)
      .k.selectFrom("user")
      .select(["name", "image"])
      .where("email", "=", "private@gmail.com")
      .executeTakeFirstOrThrow();
    expect(user).toEqual({ name: "Pri Vate", image: "https://lh3.example/p.jpg" });
  });

  it("adds the workspace to an existing account that signs in through the invitation", async () => {
    const { w, id } = await setup();
    const existing = await createUser({ email: "known@acme.com" });
    const start = await call(
      req(`/api/invitations/${id}/accept/social`, { method: "POST", body: { provider: "google" } }),
    );
    mockTokenEndpoint("google", {
      sub: "g-known",
      email: "known@acme.com",
      email_verified: true,
      name: "Known",
    });
    const { res } = await completeOAuth(start, "google");
    expect(res.headers.get("location")).toBe(`/workspace/${w.id}`);
    const member = await getDb(env.DB)
      .k.selectFrom("member")
      .select("role")
      .where("organizationId", "=", w.id)
      .where("userId", "=", existing.id)
      .executeTakeFirst();
    expect(member?.role).toBe("member");
  });

  it("refuses providers that aren't enabled, and dead invitations", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    const w = await createWorkspace();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "x@acme.com",
    });
    expect(
      (
        await call(
          req(`/api/invitations/${id}/accept/social`, {
            method: "POST",
            body: { provider: "microsoft" },
          }),
        )
      ).status,
    ).toBe(404);
    const expired = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "y@acme.com",
      expiresInMs: -1,
    });
    await configureProvider("google", { adminId: admin.id });
    const res = await call(
      req(`/api/invitations/${expired}/accept/social`, {
        method: "POST",
        body: { provider: "google" },
      }),
    );
    expect((await json(res)).code).toBe("INVITATION_EXPIRED");
  });
});
