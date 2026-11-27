import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { STALE_ACCEPT_MS } from "../../src/repositories/invitations";
import {
  addMember,
  call,
  createInvitationRow,
  createWorkspace,
  json,
  req,
  sessionCookie,
  signedInUser,
} from "../support/fixtures";

const PASSWORD = "a long enough password";

async function setup(email = `new${Math.random().toString(36).slice(2, 8)}@example.com`) {
  const w = await createWorkspace({ name: `Support ${email}` });
  const admin = await signedInUser({ name: "Ada" });
  await addMember(w.id, admin.id, "admin");
  const id = await createInvitationRow({
    workspaceId: w.id,
    inviterId: admin.id,
    email,
    role: "member",
  });
  return { w, admin, id, email };
}

function accept(id: string, body: Record<string, unknown>, cookie?: string) {
  return call(req(`/api/invitations/${id}/accept`, { method: "POST", body, cookie }));
}

describe("accepting invitations (User Story 3)", () => {
  it("creates a new account with the invited, verified email, signs in and joins with the role", async () => {
    const { w, id, email } = await setup();
    const res = await accept(id, { name: "Ana", password: PASSWORD });
    expect(res.status).toBe(201);
    expect(await json(res)).toEqual({ workspaceId: w.id });
    const cookie = sessionCookie(res);
    const me = await json<{
      user: { email: string; isDeploymentAdmin: boolean };
      workspaces: { id: string; role: string }[];
    }>(await call(req("/api/me", { cookie })));
    expect(me.user.email).toBe(email);
    expect(me.workspaces).toEqual([
      { id: w.id, name: `Support ${email}`, role: "member", archived: false },
    ]);
    const db = getDb(env.DB);
    const user = await db.k
      .selectFrom("user")
      .select(["emailVerified", "role"])
      .where("email", "=", email)
      .executeTakeFirstOrThrow();
    expect(user).toEqual({ emailVerified: 1, role: "user" });
    const inv = await db.k
      .selectFrom("invitation")
      .select("status")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    expect(inv.status).toBe("accepted");
    const actions = (
      await db.k
        .selectFrom("audit_log_entry")
        .select("action")
        .where("workspace_id", "=", w.id)
        .execute()
    ).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["invitation.accepted", "member.added"]));
  });

  it("asks an existing account to sign in first, then adds the workspace without a duplicate user", async () => {
    const existing = await signedInUser();
    const { w, id } = await setup(existing.email);
    const anon = await accept(id, { name: "Dup", password: PASSWORD });
    expect(anon.status).toBe(409);
    expect((await json(anon)).code).toBe("ACCOUNT_EXISTS_SIGN_IN");
    const signedIn = await accept(id, {}, existing.cookie);
    expect(signedIn.status).toBe(201);
    const users = await getDb(env.DB)
      .k.selectFrom("user")
      .select("id")
      .where("email", "=", existing.email)
      .execute();
    expect(users).toHaveLength(1);
    const member = await getDb(env.DB)
      .k.selectFrom("member")
      .select("role")
      .where("organizationId", "=", w.id)
      .where("userId", "=", existing.id)
      .executeTakeFirstOrThrow();
    expect(member.role).toBe("member");
  });

  it("refuses a second acceptance (the `accepting` guard)", async () => {
    const { id } = await setup();
    const [a, b] = await Promise.all([
      accept(id, { name: "One", password: PASSWORD }),
      accept(id, { name: "Two", password: PASSWORD }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 404].sort((x, y) => x - y));
    expect((await accept(id, { name: "Three", password: PASSWORD })).status).toBe(404);
  });

  it("takes over a stalled `accepting` guard after 2 minutes", async () => {
    const w = await createWorkspace();
    const admin = await signedInUser();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "stalled@example.com",
      status: "accepting",
      acceptingAt: Date.now() - STALE_ACCEPT_MS - 1000,
    });
    expect((await accept(id, { name: "Late", password: PASSWORD })).status).toBe(201);
  });

  it("explains expired and revoked invitations", async () => {
    const w = await createWorkspace();
    const admin = await signedInUser();
    const expired = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "e@example.com",
      expiresInMs: -1,
    });
    const revoked = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "r@example.com",
      status: "canceled",
    });
    const a = await accept(expired, { name: "E", password: PASSWORD });
    expect(a.status).toBe(410);
    expect(await json(a)).toEqual({
      code: "INVITATION_EXPIRED",
      message: "This invitation has expired.",
    });
    const b = await accept(revoked, { name: "R", password: PASSWORD });
    expect(b.status).toBe(410);
    expect((await json(b)).code).toBe("INVITATION_REVOKED");
  });

  it("enforces the password rule on registration", async () => {
    const { id } = await setup();
    const res = await accept(id, { name: "Short", password: "short" });
    expect((await json(res)).code).toBe("PASSWORD_TOO_SHORT");
  });
});
