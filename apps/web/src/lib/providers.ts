/** Google and Microsoft sign-in (spec User Story 4, contracts/http-api.md). */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "./api";
import { goTo } from "./redirect";

export type ProviderId = "google" | "microsoft";
export const PROVIDER_IDS: readonly ProviderId[] = ["google", "microsoft"];

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDER_IDS as readonly string[]).includes(value);
}

interface ProviderLabel {
  (provider: ProviderId): string;
  (provider: string | undefined): string | undefined;
}

/** The display name of a provider; undefined for anything else. */
export function useProviderLabel(): ProviderLabel {
  const { t } = useTranslation();
  const labels: Record<ProviderId, () => string> = {
    google: () => t("signIn.providerGoogle"),
    microsoft: () => t("signIn.providerMicrosoft"),
  };
  return ((provider: string | undefined) =>
    isProviderId(provider) ? labels[provider]() : undefined) as ProviderLabel;
}

/** The enabled providers, for the sign-in page's buttons (public). */
export const setupProvidersQuery = queryOptions({
  queryKey: ["setup-providers"],
  queryFn: () =>
    unwrap<{ providers: ProviderId[] }>(api.api.setup.providers.$get()).then((r) => r.providers),
  staleTime: 60_000,
});

/** Where a provider sign-in that fails comes back to, with `?error=CODE` (http-api.md). */
const PROVIDER_ERROR_PATH = "/sign-in";

/**
 * Starts a provider sign-in from the sign-in page and leaves for the provider. New accounts are
 * only created through the server's gate (an invitation or auto-join), whatever the flags say.
 */
export async function signInWithProvider(
  provider: ProviderId,
  next: string | null,
  /** Feature 013: the provider's signed query when this sign-in is for an AI client. */
  oauthQuery: string | null = null,
) {
  const { url } = await unwrap<{ url: string }>(
    fetch("/api/auth/sign-in/social", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider,
        callbackURL: next ?? "/",
        errorCallbackURL: PROVIDER_ERROR_PATH,
        requestSignUp: true,
        disableRedirect: true,
        ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
      }),
    }),
  );
  goTo(url);
}

/** Accepts an invitation by signing in with a provider (FR-019a). */
export async function acceptWithProvider(invitationId: string, provider: ProviderId) {
  const { redirectUrl } = await unwrap<{ redirectUrl: string }>(
    api.api.invitations[":id"].accept.social.$post({
      param: { id: invitationId },
      json: { provider },
    }),
  );
  goTo(redirectUrl);
}

/** Connects a provider to the signed-in account, from the profile. */
export async function linkProvider(provider: ProviderId) {
  const { redirectUrl } = await unwrap<{ redirectUrl: string }>(
    api.api.me.accounts[":provider"].link.$post({ param: { provider } }),
  );
  goTo(redirectUrl);
}

export type AccountProvider = ProviderId | "credential";

export const accountsQuery = queryOptions({
  queryKey: ["me", "accounts"],
  queryFn: () => unwrap<{ provider: AccountProvider }[]>(api.api.me.accounts.$get()),
});

// Deployment admin: sign-in settings (contracts/http-api.md "Deployment administration").

export type ProviderSettings = InferResponseType<typeof api.api.admin.providers.$get, 200>[number];

export const adminProvidersQuery = queryOptions({
  queryKey: ["admin", "providers"],
  queryFn: () => unwrap<ProviderSettings[]>(api.api.admin.providers.$get()),
});

export interface CredentialsInput {
  clientId: string;
  /** Left out keeps the saved secret (it's never sent back, FR-018). */
  clientSecret?: string;
  microsoftTenantId?: string | null;
}

export function saveCredentials(provider: ProviderId, json: CredentialsInput) {
  return unwrap<{ provider: ProviderId; pending: boolean }>(
    api.api.admin.providers[":provider"].$put({ param: { provider }, json }),
  );
}

export function startProviderTest(provider: ProviderId) {
  return unwrap<{ authorizeUrl: string }>(
    api.api.admin.providers[":provider"].test.$post({ param: { provider } }),
  );
}

export function enableProvider(provider: ProviderId) {
  return unwrap(api.api.admin.providers[":provider"].enable.$post({ param: { provider } }));
}

export function providerOnlyUserCount(provider: ProviderId) {
  return unwrap<{ count: number }>(
    api.api.admin.providers[":provider"]["provider-only-users"].$get({ param: { provider } }),
  ).then((r) => r.count);
}

export function disableProvider(provider: ProviderId, endSessionsOfProviderOnlyUsers: boolean) {
  return unwrap(
    api.api.admin.providers[":provider"].disable.$post({
      param: { provider },
      json: { endSessionsOfProviderOnlyUsers },
    }),
  );
}

/** The message type the test popup posts to its opener (server `TEST_RESULT_MESSAGE`). */
export const PROVIDER_TEST_MESSAGE = "ppm-provider-test";

export interface ProviderTestResult {
  ok: boolean;
  /** Already the catalog sentence, e.g. "Google sign-in works." */
  message: string;
}

/**
 * The test result in a `message` event, or null for anything else. Only our own origin counts:
 * the popup ends on our callback page, and any other window could post a fake success.
 */
export function readProviderTestResult(
  event: Pick<MessageEvent, "origin" | "data">,
  origin: string,
): ProviderTestResult | null {
  if (event.origin !== origin) return null;
  const data = event.data as Partial<ProviderTestResult & { type: string }> | null;
  if (data?.type !== PROVIDER_TEST_MESSAGE || typeof data.ok !== "boolean") return null;
  return { ok: data.ok, message: typeof data.message === "string" ? data.message : "" };
}

/** The callback URL to register with the provider; the test uses the same one (research R3). */
export function redirectUri(origin: string, provider: ProviderId): string {
  return new URL(`/api/auth/callback/${provider}`, origin).toString();
}
