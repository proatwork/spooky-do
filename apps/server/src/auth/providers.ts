/**
 * Google and Microsoft, configured in the app (constitution VII, research R3). Built from D1 when
 * the auth instance is built; a config_version change rebuilds it.
 */
import type { BetterAuthOptions } from "better-auth";
import { decryptSecret } from "../ports/secrets";
import { listProviders, type ProviderRow } from "../repositories/providers";
import { isMicrosoftProfileVerified } from "./verified-email";

type SocialProviders = NonNullable<BetterAuthOptions["socialProviders"]>;

/** Research R4: Microsoft accepts any account (invitations), and our tenant rule decides verification. */
const MICROSOFT_AUTHORITY_TENANT = "common";

export interface ProviderCredentials {
  clientId: string;
  clientSecret: string;
  microsoftTenantId: string | null;
}

export async function activeCredentials(
  row: ProviderRow,
  secretsKey: string,
): Promise<ProviderCredentials> {
  return {
    clientId: row.client_id,
    clientSecret: await decryptSecret(secretsKey, row.client_secret_enc),
    microsoftTenantId: row.microsoft_tenant_id,
  };
}

export function googleOptions(creds: ProviderCredentials) {
  return {
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    // Only our routes may start a sign-in that creates an account (research R3).
    disableImplicitSignUp: true,
    prompt: "select_account" as const,
  };
}

export function microsoftOptions(creds: ProviderCredentials) {
  return {
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    tenantId: MICROSOFT_AUTHORITY_TENANT,
    disableImplicitSignUp: true,
    // The profile photo would be stored inline as a data URL; people get initials instead.
    disableProfilePhoto: true,
    prompt: "select_account" as const,
    // Research R4: a Microsoft email counts as verified only from the company's own tenant.
    mapProfileToUser: (profile: Record<string, unknown>) => ({
      emailVerified: isMicrosoftProfileVerified(profile, creds.microsoftTenantId),
    }),
  };
}

/** The enabled providers, with decrypted secrets, for the better-auth instance. */
export async function buildSocialProviders(
  d1: D1Database,
  secretsKey: string,
): Promise<SocialProviders> {
  const rows = (await listProviders(d1)).filter((r) => r.enabled === 1);
  const providers: SocialProviders = {};
  for (const row of rows) {
    const creds = await activeCredentials(row, secretsKey);
    if (row.provider === "google") providers.google = googleOptions(creds);
    else providers.microsoft = microsoftOptions(creds);
  }
  return providers;
}
