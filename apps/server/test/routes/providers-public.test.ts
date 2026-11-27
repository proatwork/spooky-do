/**
 * The public provider list behind the sign-in page's buttons (spec User Story 4 scenario 2):
 * enabled providers only, no secrets, no session needed.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, callWith, createUser, json, req } from "../support/fixtures";
import { configureProvider } from "../support/oauth";
import { countingD1, expectBudget } from "../support/query-budget";

const PATH = "/api/setup/providers";

describe("GET /api/setup/providers", () => {
  it("lists nothing while no provider is enabled", async () => {
    const res = await call(req(PATH));
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ providers: [] });
  });

  it("lists only enabled providers, without credentials, within its budget (1)", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    await configureProvider("microsoft", { adminId: admin.id, enabled: false });

    const counter = countingD1(env.DB);
    await callWith(req("/api/setup/providers"), { DB: counter.db }); // warm the auth instance
    const res = await expectBudget(counter, 1, () =>
      callWith(req("/api/setup/providers"), { DB: counter.db }),
    );
    const text = await res.clone().text();
    expect(await json(res)).toEqual({ providers: ["google"] });
    expect(text).not.toContain("google-client");
  });
});
