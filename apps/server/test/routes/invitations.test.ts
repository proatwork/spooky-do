import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { setEmailSender } from "../../src/ports/email";
import { getDb } from "../../src/repositories/db";
import { fakeEmailSender } from "../support/fake-email";
import {
  addMember,
  call,
  callWith,
  createInvitationRow,
  createWorkspace,
  json,
  req,
  signedInUser,
} from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

let restoreEmail: (() => void) | undefined;
afterEach(() => restoreEmail?.());

interface Created {
  invitation: { id: string; email: string; role: string; expiresAt: string };
  link?: string;
}

let n = 0;
async function setup() {
  const w = await createWorkspace({ name: `Engineering ${++n}` });
  const admin = await signedInUser({ name: "Ada" });
  await addMember(w.id, admin.id, "admin");
  return { w, admin };
}

function invite(workspaceId: string, cookie: string, email: string, role = "member") {
  return call(
    req(`/api/workspaces/${workspaceId}/invitations`, {
      method: "POST",
      cookie,
      body: { email, role },
    }),
  );
}

describe("invitations (FR-010, FR-011)", () => {
  it("returns a copyable link when email isn't configured", async () => {
    const { w, admin } = await setup();
    const res = await invite(w.id, admin.cookie, "Ana@Example.com");
    expect(res.status).toBe(201);
    const body = await json<Created>(res);
    expect(body.invitation).toMatchObject({ email: "ana@example.com", role: "member" });
    expect(body.link).toBe(`https://ppm.test/invitation/${body.invitation.id}`);
    expect(body.invitation.id).toMatch(/^[A-Za-z0-9]{32}$/);
    const days = (Date.parse(body.invitation.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
  });

  it("emails the invitation (and returns no link) when email is configured", async () => {
    const sender = fakeEmailSender();
    restoreEmail = setEmailSender(sender);
    const { w, admin } = await setup();
    const body = await json<Created>(await invite(w.id, admin.cookie, "bo@example.com", "viewer"));
    expect(body.link).toBeUndefined();
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]?.subject).toBe(`Ada invited you to Engineering ${n}`);
    expect(sender.sent[0]?.text).toContain(`/invitation/${body.invitation.id}`);
  });

  it("lets only workspace admins and deployment admins invite", async () => {
    const { w } = await setup();
    const member = await signedInUser();
    const viewer = await signedInUser();
    await addMember(w.id, member.id, "member");
    await addMember(w.id, viewer.id, "viewer");
    expect((await invite(w.id, member.cookie, "x@example.com")).status).toBe(403);
    expect((await invite(w.id, viewer.cookie, "x@example.com")).status).toBe(403);
    const da = await signedInUser({ role: "deployment_admin" });
    expect((await invite(w.id, da.cookie, "x@example.com")).status).toBe(201);
  });

  it("refuses to invite someone who is already a member", async () => {
    const { w, admin } = await setup();
    const res = await invite(w.id, admin.cookie, admin.email);
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("ALREADY_MEMBER");
  });

  it("resend issues a new link with a fresh expiry and kills the old one", async () => {
    const { w, admin } = await setup();
    const first = await json<Created>(await invite(w.id, admin.cookie, "cy@example.com"));
    const resent = await call(
      req(`/api/invitations/${first.invitation.id}/resend`, {
        method: "POST",
        cookie: admin.cookie,
        body: {},
      }),
    );
    expect(resent.status).toBe(200);
    const second = await json<Created>(resent);
    expect(second.invitation.id).not.toBe(first.invitation.id);
    const old = await json<{ status: string }>(
      await call(req(`/api/invitations/${first.invitation.id}/public`)),
    );
    expect(old.status).toBe("revoked");
    const pending = await json<{ id: string }[]>(
      await call(req(`/api/workspaces/${w.id}/invitations`, { cookie: admin.cookie })),
    );
    expect(pending.map((p) => p.id)).toEqual([second.invitation.id]);
  });

  it("revokes, and the public page then says it was withdrawn", async () => {
    const { w, admin } = await setup();
    const { invitation } = await json<Created>(await invite(w.id, admin.cookie, "di@example.com"));
    expect(
      (
        await call(
          req(`/api/invitations/${invitation.id}`, { method: "DELETE", cookie: admin.cookie }),
        )
      ).status,
    ).toBe(204);
    const pub = await json<{ status: string; inviterName: string; workspaceName: string }>(
      await call(req(`/api/invitations/${invitation.id}/public`)),
    );
    expect(pub).toMatchObject({
      status: "revoked",
      inviterName: "Ada",
      workspaceName: `Engineering ${n}`,
    });
  });

  it("shows expired invitations as expired (evaluated lazily)", async () => {
    const { w, admin } = await setup();
    const id = await createInvitationRow({
      workspaceId: w.id,
      inviterId: admin.id,
      email: "old@example.com",
      expiresInMs: -1000,
    });
    const pub = await json<{ status: string }>(await call(req(`/api/invitations/${id}/public`)));
    expect(pub.status).toBe("expired");
  });

  it("answers NOT_FOUND the same way for unknown IDs", async () => {
    const a = await call(req("/api/invitations/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/public"));
    const b = await call(req("/api/invitations/zzz/public"));
    expect(a.status).toBe(404);
    expect(await json(a)).toEqual(await json(b));
  });

  it("audits create, resend and revoke", async () => {
    const { w, admin } = await setup();
    const { invitation } = await json<Created>(await invite(w.id, admin.cookie, "ev@example.com"));
    const second = await json<Created>(
      await call(
        req(`/api/invitations/${invitation.id}/resend`, {
          method: "POST",
          cookie: admin.cookie,
          body: {},
        }),
      ),
    );
    await call(
      req(`/api/invitations/${second.invitation.id}`, { method: "DELETE", cookie: admin.cookie }),
    );
    const rows = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select("action")
      .where("workspace_id", "=", w.id)
      .execute();
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(["invitation.created", "invitation.resent", "invitation.revoked"]),
    );
  });

  it("stays within its query budgets (list 3, create 6 with the domain check, public 3)", async () => {
    const { w, admin } = await setup();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: admin.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req(`/api/workspaces/${w.id}/invitations`, { cookie: admin.cookie }), {
        DB: counter.db,
      }),
    );
    const res = await expectBudget(counter, 6, () =>
      callWith(
        req(`/api/workspaces/${w.id}/invitations`, {
          method: "POST",
          cookie: admin.cookie,
          body: { email: "bud@example.com", role: "member" },
        }),
        { DB: counter.db },
      ),
    );
    const { invitation } = await json<Created>(res);
    await expectBudget(counter, 3, () =>
      callWith(req(`/api/invitations/${invitation.id}/public`), { DB: counter.db }),
    );
  });
});
