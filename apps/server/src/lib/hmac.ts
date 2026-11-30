/**
 * HMAC keys derived from AUTH_SECRET by HKDF, one per purpose (`info`), and the base64url codec
 * signed tokens use (007 unsubscribe links, 011 plugin tokens).
 */

const encoder = new TextEncoder();

/**
 * Derived keys, kept once resolved. Never a pending Promise: Workers can't settle a promise in a
 * request other than the one that created it.
 */
const keys = new Map<string, CryptoKey>();

export async function hmacKey(authSecret: string, info: string): Promise<CryptoKey> {
  const cacheKey = `${info}\u0000${authSecret}`;
  const cached = keys.get(cacheKey);
  if (cached) return cached;
  const base = await crypto.subtle.importKey("raw", encoder.encode(authSecret), "HKDF", false, [
    "deriveKey",
  ]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(info) },
    base,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"],
  );
  keys.set(cacheKey, key);
  return key;
}

export function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
