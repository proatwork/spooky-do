/**
 * Unsubscribe links (feature 007 research R10, FR-026): `{userId}.{signature}`, an HMAC-SHA256
 * over the user ID with a key derived from AUTH_SECRET by HKDF. They don't expire; a tampered
 * one does nothing. User IDs are random, so a token names no one to anyone else.
 */

import { fromBase64Url, hmacKey, toBase64Url } from "./hmac";

const encoder = new TextEncoder();
/** HKDF `info`: a key for this purpose only, unrelated to sessions signed with AUTH_SECRET. */
const KEY_INFO = "ppm/digest-unsubscribe/v1";
/** What the signature covers, so a signature can't be reused for anything else. */
const PURPOSE = "digest-unsubscribe:";
/** Our IDs: 32 base62 characters (lib/ids.ts); better-auth's have the same shape. */
const USER_ID = /^[A-Za-z0-9]{16,64}$/;

export async function unsubscribeToken(authSecret: string, userId: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(authSecret, KEY_INFO),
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
    await hmacKey(authSecret, KEY_INFO),
    bytes,
    encoder.encode(PURPOSE + userId),
  );
  return ok ? userId : null;
}
