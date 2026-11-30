/**
 * Plugin tokens (feature 011 research R4): `ppm_pl.{pluginId}.{installationId}.{expiresAt}.
 * {scopesVersion}.{signature}`, an HMAC over everything before the signature with a key derived
 * from AUTH_SECRET for this purpose only. Minted per delivery and per scheduled run; they expire
 * after PLUGIN_TOKEN_TTL_MS. Revocation is the installation check that follows verification.
 */
import { PLUGIN_TOKEN_TTL_MS } from "@ppm/shared";
import { fromBase64Url, hmacKey, toBase64Url } from "../lib/hmac";

const KEY_INFO = "ppm/plugin-token/v1";
export const PLUGIN_TOKEN_PREFIX = "ppm_pl";
const PART = /^[A-Za-z0-9_-]{1,64}$/;
const encoder = new TextEncoder();

export interface PluginTokenClaims {
  pluginId: string;
  installationId: string;
  expiresAt: number;
  scopesVersion: number;
}

export async function mintPluginToken(
  authSecret: string,
  claims: Omit<PluginTokenClaims, "expiresAt">,
  now: number,
): Promise<string> {
  const body = [
    PLUGIN_TOKEN_PREFIX,
    claims.pluginId,
    claims.installationId,
    String(now + PLUGIN_TOKEN_TTL_MS),
    String(claims.scopesVersion),
  ].join(".");
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(authSecret, KEY_INFO),
    encoder.encode(body),
  );
  return `${body}.${toBase64Url(signature)}`;
}

/** Whether a bearer value looks like a plugin token (cheap, before any verification). */
export function isPluginToken(value: string): boolean {
  return value.startsWith(`${PLUGIN_TOKEN_PREFIX}.`);
}

/** The plugin a token names, unverified: only to pick limits before the token is checked. */
export function unverifiedPluginId(value: string): string | null {
  const parts = value.split(".");
  return parts.length === 6 && parts[0] === PLUGIN_TOKEN_PREFIX ? (parts[1] ?? null) : null;
}

/** The claims of a valid, unexpired token; null otherwise. Constant-time signature check. */
export async function verifyPluginToken(
  authSecret: string,
  token: string,
  now: number,
): Promise<PluginTokenClaims | null> {
  const parts = token.split(".");
  if (parts.length !== 6 || parts[0] !== PLUGIN_TOKEN_PREFIX) return null;
  const [, pluginId, installationId, expires, version, signature] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!PART.test(pluginId) || !PART.test(installationId)) return null;
  const expiresAt = Number(expires);
  const scopesVersion = Number(version);
  if (!Number.isInteger(expiresAt) || !Number.isInteger(scopesVersion)) return null;
  const bytes = fromBase64Url(signature);
  if (!bytes) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(authSecret, KEY_INFO),
    bytes,
    encoder.encode(parts.slice(0, 5).join(".")),
  );
  if (!ok || expiresAt <= now) return null;
  return { pluginId, installationId, expiresAt, scopesVersion };
}
