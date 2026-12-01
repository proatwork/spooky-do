/** Random tokens and their hashes: generated secrets (012 R6) and public links (014 R5). */

/** `bytes` random bytes as base64url, without padding. */
export function randomBase64Url(bytes: number): string {
  const base64 = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))));
  return base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The hex SHA-256 of `value`, for looking a token up without storing it. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
