/**
 * Research R6 spike: an invitation ID set with addOAuthServerContext survives the provider round
 * trip in better-auth's signed state, so the account-creation gate can read it on the callback.
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  createInvitationRow,
  createWorkspace,
  json,
  req,
  signedInUser,
} from "../support/fixtures";
import { completeOAuth, configureProvider, mockTokenEndpoint, startSignIn } from "../support/oauth";

afterEach(() => vi.restoreAllMocks());

describe("OAuth server context (R6)", () => {
  it("carries the invitation through the callback: the gate approves and the person joins", async () => {
    const admin = await signedInUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const w = await createWorkspace();
    await addMember(w.id, admin.id, "admin");
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "invitee@example.com",
      role: "viewer",
    });
    mockTokenEndpoint("google", {
      sub: "g-1",
      email: "someone.else@gmail.com",
      email_verified: true,
      name: "Gia",
    });
    const start = await call(
      req(`/api/invitations/${id}/accept/social`, { method: "POST", body: { provider: "google" } }),
    );
    expect(start.status).toBe(200);
    const { res } = await completeOAuth(start, "google");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/workspace/${w.id}`);
    const db = getDb(env.DB);
    const user = await db.k
      .selectFrom("user")
      .select(["id", "name", "email"])
      .where("email", "=", "someone.else@gmail.com")
      .executeTakeFirstOrThrow();
    expect(user.name).toBe("Gia");
    const member = await db.k
      .selectFrom("member")
      .select("role")
      .where("organizationId", "=", w.id)
      .where("userId", "=", user.id)
      .executeTakeFirstOrThrow();
    expect(member.role).toBe("viewer");
    const inv = await db.k
      .selectFrom("invitation")
      .select("status")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    expect(inv.status).toBe("accepted");
  });

  it("refuses an account for a provider sign-in that carries no invitation (NO_ACCESS)", async () => {
    const admin = await signedInUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    mockTokenEndpoint("google", {
      sub: "g-2",
      email: "stranger@gmail.com",
      email_verified: true,
      name: "Stranger",
    });
    const { res } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/sign-in?error=NO_ACCESS");
    const users = await getDb(env.DB)
      .k.selectFrom("user")
      .select("id")
      .where("email", "=", "stranger@gmail.com")
      .execute();
    expect(users).toEqual([]);
  });

  it("can't be spoofed with client-supplied additionalData", async () => {
    const admin = await signedInUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const w = await createWorkspace();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "x@example.com",
    });
    mockTokenEndpoint("google", {
      sub: "g-3",
      email: "spoof@gmail.com",
      email_verified: true,
      name: "Spoof",
    });
    const start = await startSignIn("google", {
      additionalData: { invitationId: id, serverContext: { invitationId: id } },
    });
    const { res } = await completeOAuth(start, "google");
    expect(res.headers.get("location")).toBe("/sign-in?error=NO_ACCESS");
    expect(
      await json<{ status: string }>(await call(req(`/api/invitations/${id}/public`))),
    ).toMatchObject({ status: "pending" });
  });
});
