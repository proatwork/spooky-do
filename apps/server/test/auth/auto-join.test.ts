import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import { createUser, createWorkspace, setDomains } from "../support/fixtures";
import {
  COMPANY_TENANT,
  completeOAuth,
  configureProvider,
  mockTokenEndpoint,
  startSignIn,
} from "../support/oauth";

afterEach(() => vi.restoreAllMocks());
// Storage is per file, so earlier tests' auto-join workspaces would leak into later ones.
beforeEach(async () => {
  await getDb(env.DB).k.updateTable("organization").set({ autoJoinEnabled: 0 }).execute();
});

async function memberships(email: string) {
  return getDb(env.DB)
    .k.selectFrom("member as m")
    .innerJoin("user as u", "u.id", "m.userId")
    .select(["m.organizationId", "m.role"])
    .where("u.email", "=", email)
    .orderBy("m.organizationId")
    .execute();
}

describe("auto-join (FR-020, FR-021)", () => {
  it("creates a verified company-domain person and adds them to every auto-join workspace", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    await setDomains(["acme.com"]);
    const a = await createWorkspace({ autoJoin: true });
    const b = await createWorkspace({ autoJoin: true });
    await getDb(env.DB)
      .k.updateTable("organization")
      .set({ autoJoinRole: "viewer" })
      .where("id", "=", b.id)
      .execute();
    await createWorkspace(); // no auto-join
    mockTokenEndpoint("google", {
      sub: "g-auto",
      email: "newbie@acme.com",
      email_verified: true,
      name: "Newbie",
    });
    const { res } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.headers.get("location")).toBe("/");
    const joined = await memberships("newbie@acme.com");
    expect(joined).toEqual(
      [
        { organizationId: a.id, role: "member" },
        { organizationId: b.id, role: "viewer" },
      ].sort((x, y) => (x.organizationId < y.organizationId ? -1 : 1)), // byte order, like SQLite
    );
  });

  it("refuses unverified emails, other domains and other Microsoft tenants (NO_ACCESS)", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    await configureProvider("microsoft", { adminId: admin.id, tenantId: COMPANY_TENANT });
    await setDomains(["acme.com"]);
    await createWorkspace({ autoJoin: true });
    const cases: [provider: "google" | "microsoft", claims: Record<string, unknown>][] = [
      ["google", { sub: "g-u", email: "unverified@acme.com", email_verified: false, name: "U" }],
      ["google", { sub: "g-o", email: "someone@gmail.com", email_verified: true, name: "O" }],
      [
        "microsoft",
        {
          oid: "o-t",
          tid: "99999999-9999-9999-9999-999999999999",
          email: "tenant@acme.com",
          name: "T",
        },
      ],
    ];
    for (const [provider, claims] of cases) {
      vi.restoreAllMocks();
      mockTokenEndpoint(provider, claims);
      const { res } = await completeOAuth(await startSignIn(provider), provider);
      expect(res.headers.get("location"), String(claims.email)).toBe("/sign-in?error=NO_ACCESS");
      expect(await memberships(String(claims.email))).toEqual([]);
    }
  });

  it("joins via Microsoft from the company tenant", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("microsoft", { adminId: admin.id, tenantId: COMPANY_TENANT });
    await setDomains(["acme.com"]);
    const w = await createWorkspace({ autoJoin: true });
    mockTokenEndpoint("microsoft", {
      oid: "o-in",
      tid: COMPANY_TENANT,
      email: "insider@acme.com",
      name: "In",
    });
    await completeOAuth(await startSignIn("microsoft"), "microsoft");
    expect(await memberships("insider@acme.com")).toEqual([
      { organizationId: w.id, role: "member" },
    ]);
  });

  it("creates nobody when no workspace has auto-join on", async () => {
    const admin = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: admin.id });
    await setDomains(["acme.com"]);
    mockTokenEndpoint("google", {
      sub: "g-n",
      email: "nojoin@acme.com",
      email_verified: true,
      name: "N",
    });
    const { res } = await completeOAuth(await startSignIn("google"), "google");
    expect(res.headers.get("location")).toBe("/sign-in?error=NO_ACCESS");
    expect(
      await getDb(env.DB)
        .k.selectFrom("user")
        .select("id")
        .where("email", "=", "nojoin@acme.com")
        .execute(),
    ).toEqual([]);
  });
});
