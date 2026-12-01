/**
 * better-auth's HTTP routes that the browser may call directly (contracts/http-api.md). Everything
 * else under /api/auth, including the organization and admin plugins' client routes, sign-up and
 * the OpenAPI generator, answers 404: our own routes wrap those so WorkspaceScope and the
 * deployment-admin bypass are enforced in one place (research R7).
 */
// Account linking and listing go through /api/me/accounts (User Story 4), not the raw routes.
const EXACT = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-in/social",
  "/api/auth/sign-out",
  "/api/auth/get-session",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
  "/api/auth/error",
  "/api/auth/ok",
  // Feature 013 research R6: the OAuth 2.1 endpoints AI clients and the consent page use. The
  // provider's client and consent management routes stay closed: Connected apps wraps them.
  "/api/auth/oauth2/authorize",
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/register",
  "/api/auth/oauth2/revoke",
  "/api/auth/oauth2/consent",
  "/api/auth/oauth2/continue",
  "/api/auth/jwks",
]);

const PREFIXES = ["/api/auth/callback/", "/api/auth/reset-password/"];

/**
 * Feature 013 research R11: the OAuth protocol endpoints answer in OAuth's own error format
 * (`invalid_grant` …), which clients depend on, so their answers skip our error mapping.
 */
export function isOAuthProtocolRoute(pathname: string): boolean {
  return pathname.startsWith("/api/auth/oauth2/") || pathname === "/api/auth/jwks";
}

export function isPublicAuthRoute(pathname: string): boolean {
  return EXACT.has(pathname) || PREFIXES.some((p) => pathname.startsWith(p));
}
