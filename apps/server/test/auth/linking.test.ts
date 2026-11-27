import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import { createUser, signedInUser } from "../support/fixtures";
import {
  COMPANY_TENANT,
  completeOAuth,
  configureProvider,
  mockTokenEndpoint,
  startSignIn,
} from "../support/oauth";

afterEach(() => vi.restoreAllMocks());

const OTHER_TENANT = "99999999-8888-7777-6666-555555555555";

async function accounts(userId: string) {
  return (
    await getDb(env.DB)
      .k.selectFrom("account")
      .select("providerId")
      .where("userId", "=", userId)
      .execute()
  )
    .map((a) => a.providerId)
    .sort();
}

describe("provider sign-in and linking (FR-019, R4)", () => {
  it("links Google to an existing account when Google marks the email verified", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const u = await createUser({ email: "ana@acme.com" });
    mockTokenEndpoint("google", {
      sub: "g-ana",
      email: "ana@acme.com",
      email_verified: true,
      name: "Ana",
    });
    const { res, cookie } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    expect(cookie).toContain("session_token=");
    expect(await accounts(u.id)).toEqual(["credential", "google"]);
  });

  it("doesn't link an unverified email and says why (EMAIL_NOT_VERIFIED_FOR_LINK)", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const u = await createUser({ email: "bo@acme.com" });
    mockTokenEndpoint("google", {
      sub: "g-bo",
      email: "bo@acme.com",
      email_verified: false,
      name: "Bo",
    });
    const { res } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.headers.get("location")).toBe(
      "/sign-in?error=EMAIL_NOT_VERIFIED_FOR_LINK&provider=Google",
    );
    expect(await accounts(u.id)).toEqual(["credential"]);
  });

  it("treats Microsoft as verified only from the configured company tenant", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("microsoft", { adminId: admin.id, tenantId: COMPANY_TENANT });
    const inside = await createUser({ email: "cy@acme.com" });
    const outside = await createUser({ email: "di@acme.com" });

    mockTokenEndpoint("microsoft", {
      oid: "o-cy",
      tid: COMPANY_TENANT,
      email: "cy@acme.com",
      name: "Cy",
    });
    const a = await completeOAuth(await startSignIn("microsoft"), "microsoft");
    expect(a.res.headers.get("location")).toBe("/");
    expect(await accounts(inside.id)).toEqual(["credential", "microsoft"]);
    vi.restoreAllMocks();

    // Someone else's tenant can claim any address, so it never counts as verified (nOAuth).
    mockTokenEndpoint("microsoft", {
      oid: "o-di",
      tid: OTHER_TENANT,
      email: "di@acme.com",
      name: "Di",
    });
    const b = await completeOAuth(await startSignIn("microsoft"), "microsoft");
    expect(b.res.headers.get("location")).toBe(
      "/sign-in?error=EMAIL_NOT_VERIFIED_FOR_LINK&provider=Microsoft",
    );
    expect(await accounts(outside.id)).toEqual(["credential"]);
  });

  it("refuses deactivated accounts on provider sign-in (ACCOUNT_DEACTIVATED)", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    const u = await signedInUser({ email: "ex@acme.com" });
    await getDb(env.DB).k.updateTable("user").set({ banned: 1 }).where("id", "=", u.id).execute();
    mockTokenEndpoint("google", {
      sub: "g-ex",
      email: "ex@acme.com",
      email_verified: true,
      name: "Ex",
    });
    const { res } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.headers.get("location")).toBe("/sign-in?error=ACCOUNT_DEACTIVATED");
  });

  it("refuses an unknown person with no invitation (NO_ACCESS) and creates nothing", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    mockTokenEndpoint("google", {
      sub: "g-new",
      email: "new@gmail.com",
      email_verified: true,
      name: "New",
    });
    const { res } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.headers.get("location")).toBe("/sign-in?error=NO_ACCESS");
    expect(
      await getDb(env.DB)
        .k.selectFrom("user")
        .select("id")
        .where("email", "=", "new@gmail.com")
        .execute(),
    ).toEqual([]);
  });
});
