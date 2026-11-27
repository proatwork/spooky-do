import { describe, expect, it } from "vitest";
import { withCreationApproval } from "../../src/auth/gate";
import { auth, call, req } from "../support/fixtures";

describe("account-creation gate (FR-005, R6)", () => {
  it("refuses admin createUser without an approval", async () => {
    const a = await auth();
    await expect(
      a.api.createUser({
        body: { email: "x@acme.com", name: "X", password: "correct horse battery" },
      }),
    ).rejects.toMatchObject({ body: { code: "NO_ACCESS" } });
  });

  it("allows createUser inside an approval", async () => {
    const a = await auth();
    const res = await withCreationApproval({ kind: "claim" }, () =>
      a.api.createUser({
        body: { email: "ok@acme.com", name: "Ok", password: "correct horse battery" },
      }),
    );
    expect(res.user.email).toBe("ok@acme.com");
  });

  it("has no public sign-up route", async () => {
    const res = await call(
      req("/api/auth/sign-up/email", {
        method: "POST",
        body: { email: "y@acme.com", name: "Y", password: "correct horse battery" },
      }),
    );
    expect(res.status).toBe(404);
  });

  it("hides the plugins' client routes", async () => {
    for (const path of [
      "/api/auth/organization/create",
      "/api/auth/admin/create-user",
      "/api/auth/open-api/generate-schema",
    ]) {
      const res = await call(req(path, { method: "POST", body: {} }));
      expect(res.status, path).toBe(404);
    }
  });
});
