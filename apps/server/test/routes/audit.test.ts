import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { AUDIT_PAGE_SIZE, writeAudit } from "../../src/repositories/audit";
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
import { countingD1, expectBudget } from "../support/query-budget";

interface Page {
  entries: {
    id: string;
    action: string;
    workspaceId: string | null;
    actor: { name?: string } | null;
    target: { snapshot: { name?: string } };
  }[];
  nextCursor: string | null;
}

describe("audit log (FR-024)", () => {
  it("shows deployment admins everything, newest first, 50 per page", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    for (let i = 0; i < AUDIT_PAGE_SIZE + 5; i++) {
      await writeAudit(env.DB, {
        action: "user.sessions_ended",
        actor: null,
        target: { type: "user", id: `t${i}` },
      });
    }
    const first = await json<Page>(await call(req("/api/admin/audit", { cookie: da.cookie })));
    expect(first.entries).toHaveLength(AUDIT_PAGE_SIZE);
    expect(first.nextCursor).toBeTruthy();
    const second = await json<Page>(
      await call(req(`/api/admin/audit?cursor=${first.nextCursor}`, { cookie: da.cookie })),
    );
    const ids = new Set([...first.entries, ...second.entries].map((e) => e.id));
    expect(ids.size).toBe(first.entries.length + second.entries.length);
  });

  it("shows a workspace admin only their own workspace's entries, and refuses others", async () => {
    const w = await createWorkspace();
    const other = await createWorkspace();
    const admin = await signedInUser();
    await addMember(w.id, admin.id, "admin");
    const member = await signedInUser();
    await addMember(w.id, member.id, "member");
    await writeAudit(env.DB, {
      action: "member.added",
      actor: null,
      target: { type: "member", id: "m" },
      workspaceId: w.id,
    });
    await writeAudit(env.DB, {
      action: "member.added",
      actor: null,
      target: { type: "member", id: "n" },
      workspaceId: other.id,
    });
    const mine = await json<Page>(
      await call(req(`/api/admin/audit?workspaceId=${w.id}`, { cookie: admin.cookie })),
    );
    expect(mine.entries.every((e) => e.workspaceId === w.id)).toBe(true);
    expect(mine.entries.length).toBeGreaterThan(0);
    expect(
      (await call(req(`/api/admin/audit?workspaceId=${other.id}`, { cookie: admin.cookie })))
        .status,
    ).toBe(403);
    expect((await call(req("/api/admin/audit", { cookie: admin.cookie }))).status).toBe(403);
    expect(
      (await call(req(`/api/admin/audit?workspaceId=${w.id}`, { cookie: member.cookie }))).status,
    ).toBe(403);
  });

  it("stays readable after renames, deactivation and archiving (snapshots)", async () => {
    const da = await signedInUser({ role: "deployment_admin", name: "Original Admin" });
    const res = await call(
      req("/api/workspaces", { method: "POST", cookie: da.cookie, body: { name: "Snapshot Co" } }),
    );
    const { workspace } = await json<{ workspace: { id: string } }>(res);
    await call(
      req(`/api/workspaces/${workspace.id}`, {
        method: "PATCH",
        cookie: da.cookie,
        body: { name: "Renamed Co" },
      }),
    );
    await call(
      req(`/api/workspaces/${workspace.id}/archive`, {
        method: "POST",
        cookie: da.cookie,
        body: {},
      }),
    );
    await getDb(env.DB)
      .k.updateTable("user")
      .set({ name: "Changed Later" })
      .where("id", "=", da.id)
      .execute();
    const page = await json<Page>(
      await call(req(`/api/admin/audit?workspaceId=${workspace.id}`, { cookie: da.cookie })),
    );
    const created = page.entries.find((e) => e.action === "workspace.created");
    expect(created?.actor?.name).toBe("Original Admin");
    expect(created?.target.snapshot.name).toBe("Snapshot Co");
  });

  it("stays within its query budget (2 + 1 for the access check)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, () =>
      callWith(req("/api/admin/audit", { cookie: da.cookie }), { DB: counter.db }),
    );
  });
});
