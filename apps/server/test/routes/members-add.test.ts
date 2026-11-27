import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  callWith,
  createUser,
  createWorkspace,
  json,
  req,
  signedInUser,
} from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

describe("direct add by a deployment admin (FR-009)", () => {
  it("adds an existing user with any role, effective immediately, and audits it", async () => {
    const w = await createWorkspace();
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await signedInUser();
    const res = await call(
      req(`/api/workspaces/${w.id}/members`, {
        method: "POST",
        cookie: da.cookie,
        body: { userId: u.id, role: "admin" },
      }),
    );
    expect(res.status).toBe(201);
    const me = await json<{ workspaces: { id: string; role: string }[] }>(
      await call(req("/api/me", { cookie: u.cookie })),
    );
    expect(me.workspaces).toEqual([expect.objectContaining({ id: w.id, role: "admin" })]);
    const audit = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select(["action", "details"])
      .where("workspace_id", "=", w.id)
      .executeTakeFirstOrThrow();
    expect(audit.action).toBe("member.added");
    expect(JSON.parse(audit.details)).toMatchObject({ role: "admin", via: "direct" });
  });

  it("is for deployment admins only, even workspace admins can't", async () => {
    const w = await createWorkspace();
    const admin = await signedInUser();
    await addMember(w.id, admin.id, "admin");
    const u = await createUser();
    const res = await call(
      req(`/api/workspaces/${w.id}/members`, {
        method: "POST",
        cookie: admin.cookie,
        body: { userId: u.id, role: "member" },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("refuses existing members and archived workspaces", async () => {
    const w = await createWorkspace();
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await createUser();
    await addMember(w.id, u.id, "member");
    const dup = await call(
      req(`/api/workspaces/${w.id}/members`, {
        method: "POST",
        cookie: da.cookie,
        body: { userId: u.id, role: "viewer" },
      }),
    );
    expect((await json(dup)).code).toBe("ALREADY_MEMBER");
    const archived = await createWorkspace({ archived: true });
    const res = await call(
      req(`/api/workspaces/${archived.id}/members`, {
        method: "POST",
        cookie: da.cookie,
        body: { userId: u.id, role: "viewer" },
      }),
    );
    expect((await json(res)).code).toBe("WORKSPACE_ARCHIVED");
  });
});

describe("GET /api/admin/users", () => {
  it("searches by name or email and pages by cursor", async () => {
    const da = await signedInUser({ role: "deployment_admin", name: "Zed Admin" });
    for (let i = 0; i < 3; i++)
      await createUser({ name: `Searchable ${i}`, email: `find${i}@acme.com` });
    const found = await json<{ users: { email: string }[] }>(
      await call(req("/api/admin/users?query=searchable", { cookie: da.cookie })),
    );
    expect(found.users.map((u) => u.email)).toEqual([
      "find0@acme.com",
      "find1@acme.com",
      "find2@acme.com",
    ]);
    const page = await json<{ users: { email: string }[] }>(
      await call(req("/api/admin/users?query=find&cursor=find0@acme.com", { cookie: da.cookie })),
    );
    expect(page.users.map((u) => u.email)).toEqual(["find1@acme.com", "find2@acme.com"]);
  });

  it("is for deployment admins only", async () => {
    const u = await signedInUser();
    expect((await call(req("/api/admin/users", { cookie: u.cookie }))).status).toBe(403);
  });

  it("stays within its query budgets (list 3, add 4+1)", async () => {
    const w = await createWorkspace();
    const da = await signedInUser({ role: "deployment_admin" });
    const u = await createUser();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req("/api/admin/users", { cookie: da.cookie }), { DB: counter.db }),
    );
    await expectBudget(counter, 5, () =>
      callWith(
        req(`/api/workspaces/${w.id}/members`, {
          method: "POST",
          cookie: da.cookie,
          body: { userId: u.id, role: "member" },
        }),
        { DB: counter.db },
      ),
    );
  });
});
