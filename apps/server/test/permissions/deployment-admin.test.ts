import { describe, expect, it } from "vitest";
import { requireDeploymentAdmin } from "../../src/permissions/deployment-admin";
import { signedInUser } from "../support/fixtures";
import { probeApp } from "../support/probe-app";

const probe = probeApp("/admin", requireDeploymentAdmin);

describe("requireDeploymentAdmin", () => {
  it("lets deployment admins through", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    expect((await probe("/admin", da.cookie)).status).toBe(200);
  });

  it("forbids everyone else", async () => {
    const u = await signedInUser();
    const res = await probe("/admin", u.cookie);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("FORBIDDEN");
  });
});
