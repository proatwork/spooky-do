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

describe("POST /api/workspaces and GET /api/workspaces", () => {
  it("lets a deployment admin create a workspace and become its admin member (R7)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const res = await call(
      req("/api/workspaces", { method: "POST", cookie: da.cookie, body: { name: "Engineering" } }),
    );
    expect(res.status).toBe(201);
    const { workspace } = await json<{ workspace: { id: string; name: string } }>(res);
    expect(workspace.name).toBe("Engineering");
    const db = getDb(env.DB);
    const member = await db.k
      .selectFrom("member")
      .selectAll()
      .where("organizationId", "=", workspace.id)
      .executeTakeFirstOrThrow();
    expect(member).toMatchObject({ userId: da.id, role: "admin" });
    const audit = await db.k
      .selectFrom("audit_log_entry")
      .selectAll()
      .where("workspace_id", "=", workspace.id)
      .executeTakeFirstOrThrow();
    expect(audit.action).toBe("workspace.created");
  });

  it("refuses everyone who isn't a deployment admin", async () => {
    const u = await signedInUser();
    const res = await call(
      req("/api/workspaces", { method: "POST", cookie: u.cookie, body: { name: "Nope" } }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects a name already used by an active workspace, case-insensitively", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    await call(req("/api/workspaces", { method: "POST", cookie: da.cookie, body: { name: "HR" } }));
    const res = await call(
      req("/api/workspaces", { method: "POST", cookie: da.cookie, body: { name: "hr" } }),
    );
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("NAME_TAKEN");
  });

  it("allows reusing the name of an archived workspace", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    await createWorkspace({ name: "Legacy", archived: true });
    const res = await call(
      req("/api/workspaces", { method: "POST", cookie: da.cookie, body: { name: "Legacy" } }),
    );
    expect(res.status).toBe(201);
  });

  it("lists only the person's own workspaces; deployment admins see all", async () => {
    const a = await createWorkspace({ name: "Alpha" });
    await createWorkspace({ name: "Beta" });
    const u = await signedInUser();
    await addMember(a.id, u.id, "viewer");
    const mine = await json<{ name: string; role: string }[]>(
      await call(req("/api/workspaces", { cookie: u.cookie })),
    );
    expect(mine).toEqual([{ id: a.id, name: "Alpha", role: "viewer", archived: false }]);
    const da = await signedInUser({ role: "deployment_admin" });
    const all = await json<{ name: string }[]>(
      await call(req("/api/workspaces", { cookie: da.cookie })),
    );
    expect(all.map((w) => w.name)).toEqual(expect.arrayContaining(["Alpha", "Beta"]));
  });

  it("stays within its query budgets (GET 2, POST 4)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const counter = countingD1(env.DB);
    await callWith(req("/api/workspaces", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, () =>
      callWith(req("/api/workspaces", { cookie: da.cookie }), { DB: counter.db }),
    );
    await expectBudget(counter, 4, () =>
      callWith(
        req("/api/workspaces", { method: "POST", cookie: da.cookie, body: { name: "Budget" } }),
        { DB: counter.db },
      ),
    );
  });
});
