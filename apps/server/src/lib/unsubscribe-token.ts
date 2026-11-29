/**
 * Unsubscribe links (feature 007 research R10, FR-026): `{userId}.{signature}`, an HMAC-SHA256
 * over the user ID with a key derived from AUTH_SECRET by HKDF. They don't expire; a tampered
 * one does nothing. User IDs are random, so a token names no one to anyone else.
 */

const encoder = new TextEncoder();
/** HKDF `info`: a key for this purpose only, unrelated to sessions signed with AUTH_SECRET. */
const KEY_INFO = "ppm/digest-unsubscribe/v1";
/** What the signature covers, so a signature can't be reused for anything else. */
const PURPOSE = "digest-unsubscribe:";
/** Our IDs: 32 base62 characters (lib/ids.ts); better-auth's have the same shape. */
const USER_ID = /^[A-Za-z0-9]{16,64}$/;

/**
 * Derived keys, kept once resolved. Never a pending Promise: Workers can't settle a promise in a
 * request other than the one that created it.
 */
const keys = new Map<string, CryptoKey>();

async function hmacKey(authSecret: string): Promise<CryptoKey> {
  const cached = keys.get(authSecret);
  if (cached) return cached;
  const base = await crypto.subtle.importKey("raw", encoder.encode(authSecret), "HKDF", false, [
    "deriveKey",
  ]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(KEY_INFO) },
    base,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"],
  );
  keys.set(authSecret, key);
  return key;
}

function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function unsubscribeToken(authSecret: string, userId: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(authSecret),
    encoder.encode(PURPOSE + userId),
  );
  return `${userId}.${toBase64Url(signature)}`;
}

/** The user ID a token was made for, or null when it isn't one of ours. Constant time. */
export async function verifyUnsubscribeToken(
  authSecret: string,
  token: string,
): Promise<string | null> {
  const [userId, signature, ...rest] = token.split(".");
  if (!userId || !signature || rest.length > 0 || !USER_ID.test(userId)) return null;
  const bytes = fromBase64Url(signature);
  if (!bytes) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(authSecret),
    bytes,
    encoder.encode(PURPOSE + userId),
  );
  return ok ? userId : null;
}
