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
import { countingD1, expectBudget } from "../support/query-budget";

async function actions(workspaceId: string) {
  const rows = await getDb(env.DB)
    .k.selectFrom("audit_log_entry")
    .select("action")
    .where("workspace_id", "=", workspaceId)
    .execute();
  return rows.map((r) => r.action);
}

describe("workspace management (FR-009)", () => {
  it("lets a workspace admin rename, and refuses names already in use", async () => {
    const w = await createWorkspace({ name: "Ops" });
    await createWorkspace({ name: "Taken" });
    const admin = await signedInUser();
    await addMember(w.id, admin.id, "admin");
    const ok = await call(
      req(`/api/workspaces/${w.id}`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { name: "Operations" },
      }),
    );
    expect(ok.status).toBe(200);
    expect((await json<{ workspace: { name: string } }>(ok)).workspace.name).toBe("Operations");
    const clash = await call(
      req(`/api/workspaces/${w.id}`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { name: "taken" },
      }),
    );
    expect((await json(clash)).code).toBe("NAME_TAKEN");
    expect(await actions(w.id)).toContain("workspace.renamed");
  });

  it("refuses rename to members", async () => {
    const w = await createWorkspace();
    const m = await signedInUser();
    await addMember(w.id, m.id, "member");
    const res = await call(
      req(`/api/workspaces/${w.id}`, { method: "PATCH", cookie: m.cookie, body: { name: "Nope" } }),
    );
    expect(res.status).toBe(403);
  });

  it("archives and restores (deployment admins only); archived workspaces refuse writes", async () => {
    const w = await createWorkspace({ name: "Archive me" });
    const admin = await signedInUser();
    await addMember(w.id, admin.id, "admin");
    const da = await signedInUser({ role: "deployment_admin" });
    expect(
      (
        await call(
          req(`/api/workspaces/${w.id}/archive`, {
            method: "POST",
            cookie: admin.cookie,
            body: {},
          }),
        )
      ).status,
    ).toBe(403);
    const archived = await call(
      req(`/api/workspaces/${w.id}/archive`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect((await json<{ workspace: { archived: boolean } }>(archived)).workspace.archived).toBe(
      true,
    );
    const write = await call(
      req(`/api/workspaces/${w.id}`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { name: "X" },
      }),
    );
    expect(write.status).toBe(409);
    expect((await json(write)).code).toBe("WORKSPACE_ARCHIVED");
    const invite = await call(
      req(`/api/workspaces/${w.id}/invitations`, {
        method: "POST",
        cookie: admin.cookie,
        body: { email: "a@b.co", role: "member" },
      }),
    );
    expect((await json(invite)).code).toBe("WORKSPACE_ARCHIVED");
    // Read-only, not hidden: members still see it.
    expect(
      (await call(req(`/api/workspaces/${w.id}/members`, { cookie: admin.cookie }))).status,
    ).toBe(200);
    const listed = await json<{ id: string }[]>(
      await call(req("/api/workspaces?archived=true", { cookie: admin.cookie })),
    );
    expect(listed.map((x) => x.id)).toContain(w.id);
    const active = await json<{ id: string }[]>(
      await call(req("/api/workspaces", { cookie: admin.cookie })),
    );
    expect(active.map((x) => x.id)).not.toContain(w.id);
    const restored = await call(
      req(`/api/workspaces/${w.id}/restore`, { method: "POST", cookie: da.cookie, body: {} }),
    );
    expect((await json<{ workspace: { archived: boolean } }>(restored)).workspace.archived).toBe(
      false,
    );
    expect(await actions(w.id)).toEqual(
      expect.arrayContaining(["workspace.archived", "workspace.restored"]),
    );
  });

  it("lists members for members and deployment admins, NOT_FOUND for others", async () => {
    const w = await createWorkspace();
    const m = await signedInUser({ name: "Mia" });
    await addMember(w.id, m.id, "viewer");
    const da = await signedInUser({ role: "deployment_admin" });
    const outsider = await signedInUser();
    const list = await json<{ name: string; role: string }[]>(
      await call(req(`/api/workspaces/${w.id}/members`, { cookie: m.cookie })),
    );
    expect(list).toEqual([expect.objectContaining({ name: "Mia", role: "viewer" })]);
    expect((await call(req(`/api/workspaces/${w.id}/members`, { cookie: da.cookie }))).status).toBe(
      200,
    );
    expect(
      (await call(req(`/api/workspaces/${w.id}/members`, { cookie: outsider.cookie }))).status,
    ).toBe(404);
  });

  // contracts/http-api.md: workspace-scoped routes add 1 query for the access check.
  it("stays within its query budgets (members 3, PATCH 5, archive 5)", async () => {
    const w = await createWorkspace();
    const da = await signedInUser({ role: "deployment_admin" });
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req(`/api/workspaces/${w.id}/members`, { cookie: da.cookie }), { DB: counter.db }),
    );
    // Session (1) + access check (1) + current row (1) + name check (1) + batch (1).
    await expectBudget(counter, 5, () =>
      callWith(
        req(`/api/workspaces/${w.id}`, {
          method: "PATCH",
          cookie: da.cookie,
          body: { name: "Renamed" },
        }),
        { DB: counter.db },
      ),
    );
    // Archive includes the member list for the WORKSPACE_ARCHIVED pushes.
    await expectBudget(counter, 5, () =>
      callWith(
        req(`/api/workspaces/${w.id}/archive`, { method: "POST", cookie: da.cookie, body: {} }),
        { DB: counter.db },
      ),
    );
  });
});

describe("GET /api/workspaces/{id}", () => {
  it("returns the workspace with its auto-join setting to members, NOT_FOUND to others, within budget", async () => {
    const w = await createWorkspace({ autoJoin: true });
    const m = await signedInUser();
    await addMember(w.id, m.id, "viewer");
    const outsider = await signedInUser();
    const res = await call(req(`/api/workspaces/${w.id}`, { cookie: m.cookie }));
    expect(await json(res)).toMatchObject({
      workspace: { id: w.id, autoJoinEnabled: true, autoJoinRole: "member", archived: false },
      notice: "AUTO_JOIN_NEEDS_PROVIDER",
    });
    expect((await call(req(`/api/workspaces/${w.id}`, { cookie: outsider.cookie }))).status).toBe(
      404,
    );
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: m.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req(`/api/workspaces/${w.id}`, { cookie: m.cookie }), { DB: counter.db }),
    );
  });
});
