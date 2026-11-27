/**
 * A mocked OAuth provider for workerd tests: real better-auth sign-in and callback routes, with
 * only the provider's token endpoint faked (no live Google or Microsoft in CI).
 */
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { invalidateAuth } from "../../src/auth/instance";
import { encryptSecret } from "../../src/ports/secrets";
import { getDb } from "../../src/repositories/db";
import { call, json, ORIGIN, req, testConfig } from "./fixtures";

export const TOKEN_ENDPOINTS = {
  google: "https://oauth2.googleapis.com/token",
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
} as const;
export const COMPANY_TENANT = "11111111-2222-3333-4444-555555555555";

function b64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** An unsigned ID token; better-auth decodes (doesn't verify) it on the code-exchange path. */
export function idToken(claims: Record<string, unknown>): string {
  return `${b64url({ alg: "none", typ: "JWT" })}.${b64url({ iat: Math.floor(Date.now() / 1000), ...claims })}.`;
}

export async function configureProvider(
  provider: "google" | "microsoft",
  opts: { enabled?: boolean; tenantId?: string | null; adminId: string },
): Promise<void> {
  const now = Date.now();
  const secret = await encryptSecret(testConfig().secretsKey, `${provider}-secret`);
  const db = getDb(env.DB);
  const values = {
    provider,
    enabled: opts.enabled === false ? 0 : 1,
    client_id: `${provider}-client`,
    client_secret_enc: secret,
    microsoft_tenant_id: opts.tenantId ?? null,
    credentials_updated_at: now - 1000,
    last_test_at: now,
    last_test_ok: 1,
    last_test_message: "ok",
    updated_by: opts.adminId,
    pending_client_id: null,
    pending_client_secret_enc: null,
    pending_microsoft_tenant_id: null,
  } as const;
  await db.k
    .insertInto("sign_in_provider")
    .values(values)
    .onConflict((oc) => oc.column("provider").doUpdateSet(values))
    .execute();
  await db.k
    .updateTable("deployment_settings")
    .set((eb) => ({ config_version: eb("config_version", "+", 1) }))
    .execute();
  invalidateAuth();
}

/** Replaces the provider's token endpoint with one that returns the given ID-token claims. */
export function mockTokenEndpoint(
  provider: "google" | "microsoft",
  claims: Record<string, unknown>,
) {
  const original = globalThis.fetch;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(TOKEN_ENDPOINTS[provider])) {
      return Response.json({
        access_token: "access-token",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: idToken(claims),
        scope: "openid email profile",
      });
    }
    return original(input, init);
  });
}

function cookieHeader(res: Response, existing = ""): string {
  const jar = new Map(
    existing
      .split("; ")
      .filter(Boolean)
      .map((c) => c.split("=", 2) as [string, string]),
  );
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const [name, value] = (pair ?? "").split("=", 2) as [string, string];
    jar.set(name, value);
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

/**
 * Runs a full provider round trip: start (via `start`), then the callback with a code. Returns the
 * callback response and the cookies the browser would hold.
 */
export async function completeOAuth(
  start: Response,
  provider: "google" | "microsoft",
  cookie = "",
) {
  const { url, redirectUrl } = await json<{ url?: string; redirectUrl?: string }>(start);
  const authorize = new URL((url ?? redirectUrl) as string);
  const state = authorize.searchParams.get("state") as string;
  const jar = cookieHeader(start, cookie);
  const res = await call(
    req(`/api/auth/callback/${provider}?code=test-code&state=${encodeURIComponent(state)}`, {
      cookie: jar,
      origin: null,
    }),
  );
  return { res, cookie: cookieHeader(res, jar), authorize };
}

export function startSignIn(provider: "google" | "microsoft", extra: Record<string, unknown> = {}) {
  return call(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        provider,
        callbackURL: "/",
        errorCallbackURL: "/sign-in",
        requestSignUp: true,
        disableRedirect: true,
        ...extra,
      }),
    }),
  );
}
