import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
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

describe("GET /api/me", () => {
  it("returns the person and their workspaces", async () => {
    const w = await createWorkspace({ name: "Design" });
    const u = await signedInUser({ name: "Bo Li" });
    await addMember(w.id, u.id, "member");
    const res = await call(req("/api/me", { cookie: u.cookie }));
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({
      user: {
        id: u.id,
        name: "Bo Li",
        email: u.email,
        image: null,
        position: null,
        isDeploymentAdmin: false,
        mustChangePassword: false,
        // Feature 002 contracts/http-api.md: GET /me carries the appearance.
        appearance: { theme: "auto", accent: "blue" },
        // Feature 007: null until the browser reports one.
        timeZone: null,
      },
      workspaces: [{ id: w.id, name: "Design", role: "member", archived: false }],
    });
  });

  it("requires a session", async () => {
    expect((await call(req("/api/me"))).status).toBe(401);
  });

  it("stays within its query budget (3)", async () => {
    const u = await signedInUser();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: u.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req("/api/me", { cookie: u.cookie }), { DB: counter.db }),
    );
  });
});
