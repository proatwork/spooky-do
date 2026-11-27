/**
 * Setup-code comparison (research R5, FR-001). Both values are hashed with SHA-256 before a
 * constant-time comparison, which equalizes lengths and hides the code's length. The code is
 * never logged or returned.
 */
async function sha256(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
}

export async function setupCodeMatches(entered: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(entered), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
