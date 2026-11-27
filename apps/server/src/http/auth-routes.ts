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
]);

const PREFIXES = ["/api/auth/callback/", "/api/auth/reset-password/"];

export function isPublicAuthRoute(pathname: string): boolean {
  return EXACT.has(pathname) || PREFIXES.some((p) => pathname.startsWith(p));
}
