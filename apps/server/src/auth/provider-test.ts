/**
 * The provider "Test" action (spec FR-017, research R3). It runs a real OAuth round trip with
 * better-auth's own provider code, through the real callback path, so a pass proves the
 * credentials, PKCE, client authentication and the registered redirect URI all work.
 */
import { generateRandomString } from "better-auth/crypto";
import { google, microsoft } from "better-auth/social-providers";
import { t } from "../i18n";
import { clock } from "../ports/clock";
import { decryptSecret } from "../ports/secrets";
import {
  consumeTestState,
  type ProviderId,
  type ProviderRow,
  recordTest,
  saveTestState,
  type TestState,
} from "../repositories/providers";
import type { Actor } from "../repositories/scope";
import { googleOptions, microsoftOptions, type ProviderCredentials } from "./providers";

/** Test states start with this, so the callback interceptor can recognize them without a lookup. */
export const TEST_STATE_PREFIX = "ptest_";
const STATE_RANDOM_LENGTH = 32;
const CODE_VERIFIER_LENGTH = 64;
export const PROVIDER_LABEL: Record<ProviderId, string> = {
  google: "Google",
  microsoft: "Microsoft",
};

export function callbackUrl(origin: string, provider: ProviderId): string {
  return `${origin}/api/auth/callback/${provider}`;
}

function instance(provider: ProviderId, creds: ProviderCredentials) {
  return provider === "google" ? google(googleOptions(creds)) : microsoft(microsoftOptions(creds));
}

async function credentialsFor(
  row: ProviderRow,
  secretsKey: string,
  usePending: boolean,
): Promise<ProviderCredentials> {
  const enc = usePending
    ? (row.pending_client_secret_enc ?? row.client_secret_enc)
    : row.client_secret_enc;
  return {
    clientId: usePending ? (row.pending_client_id ?? row.client_id) : row.client_id,
    clientSecret: await decryptSecret(secretsKey, enc),
    microsoftTenantId: usePending ? row.pending_microsoft_tenant_id : row.microsoft_tenant_id,
  };
}

/** Starts a test: returns the provider's authorization URL, opened by the admin in a popup. */
export async function startProviderTest(opts: {
  d1: D1Database;
  secretsKey: string;
  row: ProviderRow;
  origin: string;
  actor: Actor;
}): Promise<string> {
  const usePending = opts.row.pending_client_id !== null;
  const creds = await credentialsFor(opts.row, opts.secretsKey, usePending);
  const state = `${TEST_STATE_PREFIX}${generateRandomString(STATE_RANDOM_LENGTH, "a-z", "A-Z", "0-9")}`;
  const codeVerifier = generateRandomString(CODE_VERIFIER_LENGTH, "a-z", "A-Z", "0-9", "-_");
  const value: TestState = {
    provider: opts.row.provider,
    codeVerifier,
    usePending,
    actor: { userId: opts.actor.userId, name: opts.actor.name, email: opts.actor.email },
  };
  await saveTestState(opts.d1, state, value, clock().now());
  const url = await instance(opts.row.provider, creds).createAuthorizationURL({
    state,
    codeVerifier,
    redirectURI: callbackUrl(opts.origin, opts.row.provider),
  });
  return url.toString();
}

export interface TestOutcome {
  ok: boolean;
  message: string;
}

/** Finishes a test on the real callback path, records the result and promotes pending credentials. */
export async function finishProviderTest(opts: {
  d1: D1Database;
  secretsKey: string;
  state: string;
  code: string | null;
  providerError: string | null;
  origin: string;
  row: (provider: ProviderId) => Promise<ProviderRow | null>;
}): Promise<TestOutcome> {
  const saved = await consumeTestState(opts.d1, opts.state, clock().now());
  if (!saved) return { ok: false, message: t("errors.NOT_FOUND") };
  const label = PROVIDER_LABEL[saved.provider];
  const fail = async (reason: string): Promise<TestOutcome> => {
    const message = t("providerTest.failed", { provider: label, reason });
    await recordTest(
      opts.d1,
      saved.provider,
      { ok: false, message, usedPending: saved.usePending },
      saved.actor as Actor,
      clock().now(),
    );
    return { ok: false, message };
  };
  if (opts.providerError || !opts.code) return fail(opts.providerError ?? "no authorization code");
  const row = await opts.row(saved.provider);
  if (!row) return fail("the provider was removed");
  const creds = await credentialsFor(row, opts.secretsKey, saved.usePending);
  const provider = instance(saved.provider, creds);
  try {
    const tokens = await provider.validateAuthorizationCode({
      code: opts.code,
      codeVerifier: saved.codeVerifier,
      redirectURI: callbackUrl(opts.origin, saved.provider),
    });
    if (!tokens) return fail("no tokens were returned");
    const info = await provider.getUserInfo(tokens);
    if (!info?.user.email) return fail("no email address was returned");
    if (saved.provider === "microsoft" && creds.microsoftTenantId) {
      const tid = (info.data as Record<string, unknown>).tid;
      if (typeof tid !== "string" || tid.toLowerCase() !== creds.microsoftTenantId.toLowerCase()) {
        return fail(t("providerTest.wrongTenant", { tenant: creds.microsoftTenantId }));
      }
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  const message = t("providerTest.ok", { provider: label });
  await recordTest(
    opts.d1,
    saved.provider,
    { ok: true, message, usedPending: saved.usePending },
    saved.actor as Actor,
    clock().now(),
  );
  return { ok: true, message };
}
