import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  callWith,
  createWorkspace,
  json,
  req,
  signedInUser,
} from "../support/fixtures";
import { openLive } from "../support/live";
import { countingD1, expectBudget } from "../support/query-budget";

async function team() {
  const w = await createWorkspace();
  const admin = await signedInUser({ name: "Ada" });
  const member = await signedInUser({ name: "Bo" });
  await addMember(w.id, admin.id, "admin");
  await addMember(w.id, member.id, "member");
  return { w, admin, member };
}

const patch = (w: string, u: string, cookie: string, role: string) =>
  call(req(`/api/workspaces/${w}/members/${u}`, { method: "PATCH", cookie, body: { role } }));
const remove = (w: string, u: string, cookie: string) =>
  call(req(`/api/workspaces/${w}/members/${u}`, { method: "DELETE", cookie }));

describe("member management (User Story 6)", () => {
  it("applies a role change to the member's very next request and pushes ROLE_CHANGED", async () => {
    const { w, admin, member } = await team();
    const live = await openLive(member.cookie);
    expect(
      (await call(req(`/api/workspaces/${w.id}/invitations`, { cookie: member.cookie }))).status,
    ).toBe(403);
    expect((await patch(w.id, member.id, admin.cookie, "admin")).status).toBe(200);
    expect(
      (await call(req(`/api/workspaces/${w.id}/invitations`, { cookie: member.cookie }))).status,
    ).toBe(200);
    expect(await live.next()).toMatchObject({
      type: "ROLE_CHANGED",
      workspaceId: w.id,
      role: "admin",
    });
    expect(live.messages[0]).not.toHaveProperty("bySelf");
  });

  it("removes a member, cuts access immediately, and pushes ACCESS_REVOKED", async () => {
    const { w, admin, member } = await team();
    const live = await openLive(member.cookie);
    expect((await remove(w.id, member.id, admin.cookie)).status).toBe(204);
    expect(
      (await call(req(`/api/workspaces/${w.id}/members`, { cookie: member.cookie }))).status,
    ).toBe(404);
    expect(await live.next()).toMatchObject({
      type: "ACCESS_REVOKED",
      workspaceId: w.id,
      byAdminName: "Ada",
    });
  });

  it("lets a member leave; their acting session gets nothing, other sessions get bySelf", async () => {
    const { w, member } = await team();
    const acting = await openLive(member.cookie);
    const { signIn } = await import("../support/fixtures");
    const otherTab = await openLive(await signIn(member.email));
    expect((await remove(w.id, member.id, member.cookie)).status).toBe(204);
    expect(await otherTab.next()).toMatchObject({ type: "ACCESS_REVOKED", bySelf: true });
    expect(acting.messages).toEqual([]);
  });

  it("refuses to remove or demote the last explicit admin; deployment admins don't count (FR-015, FR-016a)", async () => {
    const { w, admin } = await team();
    const da = await signedInUser({ role: "deployment_admin" });
    const demote = await patch(w.id, admin.id, da.cookie, "member");
    expect(demote.status).toBe(409);
    expect((await json(demote)).code).toBe("LAST_WORKSPACE_ADMIN");
    const leave = await remove(w.id, admin.id, admin.cookie);
    expect((await json(leave)).code).toBe("LAST_WORKSPACE_ADMIN");
  });

  it("allows demoting an admin once another admin exists", async () => {
    const { w, admin, member } = await team();
    await patch(w.id, member.id, admin.cookie, "admin");
    expect((await patch(w.id, admin.id, admin.cookie, "viewer")).status).toBe(200);
  });

  it("can't end up with no admin under simultaneous demotions", async () => {
    const { w, admin, member } = await team();
    await patch(w.id, member.id, admin.cookie, "admin");
    const da = await signedInUser({ role: "deployment_admin" });
    await Promise.all([
      patch(w.id, admin.id, da.cookie, "member"),
      patch(w.id, member.id, da.cookie, "member"),
    ]);
    const admins = await getDb(env.DB)
      .k.selectFrom("member")
      .select("userId")
      .where("organizationId", "=", w.id)
      .where("role", "=", "admin")
      .execute();
    expect(admins.length).toBeGreaterThanOrEqual(1);
  });

  it("forbids members from changing roles or removing others", async () => {
    const { w, admin, member } = await team();
    expect((await patch(w.id, admin.id, member.cookie, "viewer")).status).toBe(403);
    expect((await remove(w.id, admin.id, member.cookie)).status).toBe(403);
  });

  it("audits role changes and removals", async () => {
    const { w, admin, member } = await team();
    await patch(w.id, member.id, admin.cookie, "viewer");
    await remove(w.id, member.id, admin.cookie);
    const rows = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select(["action", "details"])
      .where("workspace_id", "=", w.id)
      .execute();
    expect(rows.map((r) => r.action)).toEqual(["member.role_changed", "member.removed"]);
    expect(JSON.parse(rows[0]?.details ?? "{}")).toEqual({ from: "member", to: "viewer" });
  });

  it("pushes WORKSPACE_ARCHIVED to members when archived", async () => {
    const { w, member } = await team();
    const live = await openLive(member.cookie);
    const da = await signedInUser({ role: "deployment_admin" });
    await call(
      req(`/api/workspaces/${w.id}/archive`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect(await live.next()).toMatchObject({ type: "WORKSPACE_ARCHIVED", workspaceId: w.id });
  });

  it("stays within its query budgets (role change 5, remove 6)", async () => {
    const { w, admin, member } = await team();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: admin.cookie }), { DB: counter.db });
    // Session + access + target user + current role + batch.
    await expectBudget(counter, 5, () =>
      callWith(
        req(`/api/workspaces/${w.id}/members/${member.id}`, {
          method: "PATCH",
          cookie: admin.cookie,
          body: { role: "viewer" },
        }),
        { DB: counter.db },
      ),
    );
    // The same, plus the workspace name for the removal notice.
    await expectBudget(counter, 6, () =>
      callWith(
        req(`/api/workspaces/${w.id}/members/${member.id}`, {
          method: "DELETE",
          cookie: admin.cookie,
        }),
        { DB: counter.db },
      ),
    );
  });
});
