import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, json, req, signedInUser } from "../support/fixtures";
import { configureProvider } from "../support/oauth";
import { countingD1, expectBudget } from "../support/query-budget";

afterEach(() => vi.restoreAllMocks());

const SECRET = "super-secret-value-123";

async function admin() {
  return signedInUser({ role: "deployment_admin" });
}

function put(cookie: string, provider: string, body: Record<string, unknown>) {
  return call(req(`/api/admin/providers/${provider}`, { method: "PUT", cookie, body }));
}

async function configVersion() {
  return (
    await getDb(env.DB)
      .k.selectFrom("deployment_settings")
      .select("config_version")
      .executeTakeFirstOrThrow()
  ).config_version;
}

describe("sign-in provider settings (FR-017, FR-018)", () => {
  it("never returns a saved secret, only hasSecret (SC-006)", async () => {
    const a = await admin();
    expect((await put(a.cookie, "google", { clientId: "gid", clientSecret: SECRET })).status).toBe(
      200,
    );
    const res = await call(req("/api/admin/providers", { cookie: a.cookie }));
    const text = await res.clone().text();
    expect(text).not.toContain(SECRET);
    const list =
      await json<{ provider: string; hasSecret: boolean; clientId: string; enabled: boolean }[]>(
        res,
      );
    expect(list.find((p) => p.provider === "google")).toMatchObject({
      hasSecret: true,
      clientId: "gid",
      enabled: false,
    });
    const row = await getDb(env.DB)
      .k.selectFrom("sign_in_provider")
      .select("client_secret_enc")
      .executeTakeFirstOrThrow();
    expect(row.client_secret_enc.startsWith("$ba$1$")).toBe(true);
  });

  it("requires a passing test before enabling (TEST_REQUIRED)", async () => {
    const a = await admin();
    await put(a.cookie, "google", { clientId: "gid", clientSecret: SECRET });
    const res = await call(
      req("/api/admin/providers/google/enable", { method: "POST", cookie: a.cookie, body: {} }),
    );
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("TEST_REQUIRED");
  });

  it("refuses a test without credentials (CREDENTIALS_MISSING)", async () => {
    const a = await admin();
    const res = await call(
      req("/api/admin/providers/microsoft/test", { method: "POST", cookie: a.cookie, body: {} }),
    );
    expect((await json(res)).code).toBe("CREDENTIALS_MISSING");
  });

  it("returns an authorization URL on the real callback path for a test", async () => {
    const a = await admin();
    await put(a.cookie, "google", { clientId: "gid", clientSecret: SECRET });
    const res = await call(
      req("/api/admin/providers/google/test", { method: "POST", cookie: a.cookie, body: {} }),
    );
    const { authorizeUrl } = await json<{ authorizeUrl: string }>(res);
    const url = new URL(authorizeUrl);
    expect(url.searchParams.get("redirect_uri")).toBe("https://ppm.test/api/auth/callback/google");
    expect(url.searchParams.get("state")?.startsWith("ptest_")).toBe(true);
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
  });

  it("keeps an enabled provider's credentials working until the new ones pass the test", async () => {
    const a = await admin();
    await configureProvider("google", { adminId: a.id });
    const res = await put(a.cookie, "google", { clientId: "new-id", clientSecret: "new-secret" });
    expect(await json(res)).toEqual({ provider: "google", pending: true });
    const row = await getDb(env.DB)
      .k.selectFrom("sign_in_provider")
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      enabled: 1,
      client_id: "google-client",
      pending_client_id: "new-id",
    });
  });

  it("bumps config_version when credentials are saved or a provider is enabled or disabled", async () => {
    const a = await admin();
    const v0 = await configVersion();
    await put(a.cookie, "microsoft", { clientId: "mid", clientSecret: SECRET });
    expect(await configVersion()).toBe(v0 + 1);
    await call(
      req("/api/admin/providers/microsoft/disable", { method: "POST", cookie: a.cookie, body: {} }),
    );
    expect(await configVersion()).toBe(v0 + 2);
  });

  it("disabling reports provider-only users and can end their sessions", async () => {
    const a = await admin();
    await configureProvider("google", { adminId: a.id });
    const u = await signedInUser();
    const db = getDb(env.DB);
    // Make `u` a Google-only person.
    await db.k
      .updateTable("account")
      .set({ providerId: "google", accountId: "g-only" })
      .where("userId", "=", u.id)
      .execute();
    const count = await json<{ count: number }>(
      await call(req("/api/admin/providers/google/provider-only-users", { cookie: a.cookie })),
    );
    expect(count.count).toBe(1);
    const res = await call(
      req("/api/admin/providers/google/disable", {
        method: "POST",
        cookie: a.cookie,
        body: { endSessionsOfProviderOnlyUsers: true },
      }),
    );
    expect(await json(res)).toEqual({ provider: "google", providerOnlyUsers: 1, sessionsEnded: 1 });
    expect((await call(req("/api/me", { cookie: u.cookie }))).status).toBe(401);
  });

  it("audits every provider change", async () => {
    const a = await admin();
    await put(a.cookie, "google", { clientId: "gid", clientSecret: SECRET });
    await call(
      req("/api/admin/providers/google/disable", { method: "POST", cookie: a.cookie, body: {} }),
    );
    const actions = (
      await getDb(env.DB)
        .k.selectFrom("audit_log_entry")
        .select("action")
        .where("target_type", "=", "provider")
        .execute()
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(["provider.credentials_changed", "provider.disabled"]),
    );
  });

  it("is for deployment admins only", async () => {
    const u = await signedInUser();
    expect((await call(req("/api/admin/providers", { cookie: u.cookie }))).status).toBe(403);
  });

  it("stays within its query budgets (GET 2, PUT 4)", async () => {
    const a = await admin();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: a.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, () =>
      callWith(req("/api/admin/providers", { cookie: a.cookie }), { DB: counter.db }),
    );
    await expectBudget(counter, 4, () =>
      callWith(
        req("/api/admin/providers/google", {
          method: "PUT",
          cookie: a.cookie,
          body: { clientId: "x", clientSecret: "y" },
        }),
        { DB: counter.db },
      ),
    );
  });
});
