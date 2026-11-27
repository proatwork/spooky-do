import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, json, req, signedInUser } from "../support/fixtures";
import { COMPANY_TENANT, mockTokenEndpoint } from "../support/oauth";

afterEach(() => vi.restoreAllMocks());

async function startTest(provider: "google" | "microsoft", body: Record<string, unknown>) {
  const a = await signedInUser({ role: "deployment_admin" });
  await call(req(`/api/admin/providers/${provider}`, { method: "PUT", cookie: a.cookie, body }));
  const res = await call(
    req(`/api/admin/providers/${provider}/test`, { method: "POST", cookie: a.cookie, body: {} }),
  );
  const { authorizeUrl } = await json<{ authorizeUrl: string }>(res);
  return { a, state: new URL(authorizeUrl).searchParams.get("state") as string };
}

function callback(provider: string, state: string, extra = "code=test-code") {
  return call(
    req(`/api/auth/callback/${provider}?${extra}&state=${encodeURIComponent(state)}`, {
      origin: null,
    }),
  );
}

describe("provider Test callback (R3)", () => {
  it("handles a test state on the real callback path, records success and allows enabling", async () => {
    const { a, state } = await startTest("google", { clientId: "gid", clientSecret: "gsecret" });
    mockTokenEndpoint("google", {
      sub: "g",
      email: "admin@acme.com",
      email_verified: true,
      name: "Admin",
    });
    const res = await callback("google", state);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Google sign-in works.");
    expect(html).toContain("ppm-provider-test");
    const enable = await call(
      req("/api/admin/providers/google/enable", { method: "POST", cookie: a.cookie, body: {} }),
    );
    expect(enable.status).toBe(200);
  });

  it("reports what the provider rejected", async () => {
    const { state } = await startTest("google", { clientId: "gid", clientSecret: "gsecret" });
    const res = await callback(
      "google",
      state,
      "error=invalid_client&error_description=bad+secret",
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain(
      "Google rejected the credentials: bad secret. Check the client ID and secret.",
    );
    const row = await getDb(env.DB)
      .k.selectFrom("sign_in_provider")
      .select(["enabled", "last_test_ok", "last_test_message"])
      .executeTakeFirstOrThrow();
    // Enabled by the previous test: the working credentials keep their passing status.
    expect(row.enabled).toBe(1);
    expect(row.last_test_ok).toBe(1);
    expect(row.last_test_message).toContain("bad secret");
  });

  it("fails a Microsoft test from the wrong tenant", async () => {
    const { state } = await startTest("microsoft", {
      clientId: "mid",
      clientSecret: "msecret",
      microsoftTenantId: COMPANY_TENANT,
    });
    mockTokenEndpoint("microsoft", {
      oid: "o-1",
      tid: "99999999-9999-9999-9999-999999999999",
      email: "a@other.com",
      name: "A",
    });
    const res = await callback("microsoft", state);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain(COMPANY_TENANT);
  });

  it("is single-use", async () => {
    const { state } = await startTest("google", { clientId: "gid", clientSecret: "gsecret" });
    mockTokenEndpoint("google", {
      sub: "g",
      email: "admin@acme.com",
      email_verified: true,
      name: "Admin",
    });
    expect((await callback("google", state)).status).toBe(200);
    expect((await callback("google", state)).status).toBe(400);
  });

  it("passes every other state through to better-auth", async () => {
    const res = await callback("google", "not-a-test-state");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^\/sign-in\?error=/);
  });

  it("promotes pending credentials on a passing test", async () => {
    const a = await signedInUser({ role: "deployment_admin" });
    const { configureProvider } = await import("../support/oauth");
    await configureProvider("google", { adminId: a.id });
    await call(
      req("/api/admin/providers/google", {
        method: "PUT",
        cookie: a.cookie,
        body: { clientId: "next-id", clientSecret: "next-secret" },
      }),
    );
    const res = await call(
      req("/api/admin/providers/google/test", { method: "POST", cookie: a.cookie, body: {} }),
    );
    const state = new URL(
      (await json<{ authorizeUrl: string }>(res)).authorizeUrl,
    ).searchParams.get("state") as string;
    mockTokenEndpoint("google", {
      sub: "g",
      email: "admin@acme.com",
      email_verified: true,
      name: "Admin",
    });
    expect((await callback("google", state)).status).toBe(200);
    const row = await getDb(env.DB)
      .k.selectFrom("sign_in_provider")
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({ client_id: "next-id", pending_client_id: null, enabled: 1 });
  });
});
