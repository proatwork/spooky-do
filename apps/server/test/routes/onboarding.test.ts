import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, callWith, createWorkspace, json, req, signedInUser } from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

describe("GET /api/onboarding (FR-003a)", () => {
  it("reports both steps as open on a fresh deployment, then the workspace step as done", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const before = await json(await call(req("/api/onboarding", { cookie: da.cookie })));
    expect(before).toEqual({
      steps: [
        { id: "workspace", done: false },
        { id: "invite", done: false },
      ],
    });
    await createWorkspace();
    const after = await json(await call(req("/api/onboarding", { cookie: da.cookie })));
    expect(after).toEqual({
      steps: [
        { id: "workspace", done: true },
        { id: "invite", done: false },
      ],
    });
  });

  it("is for deployment admins only", async () => {
    const u = await signedInUser();
    expect((await call(req("/api/onboarding", { cookie: u.cookie }))).status).toBe(403);
  });

  it("stays within its query budget (2)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const counter = countingD1(env.DB);
    await callWith(req("/api/onboarding", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, () =>
      callWith(req("/api/onboarding", { cookie: da.cookie }), { DB: counter.db }),
    );
  });
});
