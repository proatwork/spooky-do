/**
 * Where a page load should go (spec User Story 1 scenario 1 and 4, User Story 2, User Story 7):
 * - an unclaimed deployment shows only /setup
 * - a claimed deployment never shows /setup
 * - signed-out people go to /sign-in?next=<path>, and come back after signing in
 * - a forced password change goes to /change-password first
 */
export type SetupState = "no_code" | "unclaimed" | "claimed";

export const PUBLIC_PATHS = [
  "/sign-in",
  "/reset-password",
  "/invitation/",
  // Feature 007 FR-024: unsubscribing needs no sign-in.
  "/unsubscribe/",
  // Feature 014: a project's public link is for people without an account.
  "/share/",
] as const;

export interface GuardInput {
  setupState: SetupState;
  signedIn: boolean;
  mustChangePassword: boolean;
  path: string;
  /** The query string, e.g. `?task=ONB-4`, kept through sign-in (feature 005 FR-004). */
  search?: string;
}

export function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.some((p) =>
    p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`),
  );
}

const PROBE_ORIGIN = "https://same-origin.invalid";

/**
 * Only same-origin absolute paths may be used as a post-sign-in target. Control characters and
 * backslashes are refused outright, because URL parsing strips or rewrites them ("/\t/evil.com"
 * resolves to evil.com).
 */
export function safeNext(next: string | null | undefined): string | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point.
  if (!next?.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) return null;
  try {
    const url = new URL(next, PROBE_ORIGIN);
    return url.origin === PROBE_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

/**
 * The query string exactly as the browser has it. The router's `searchStr` is parsed and written
 * back (`state=1.0` becomes `state=1`), which breaks a signed query such as the OAuth provider's
 * (feature 013 research R11). The browser's own is used whenever it shows the same page.
 */
export function rawSearch(pathname: string, routerSearchStr: string): string {
  return window.location.pathname === pathname ? window.location.search : routerSearchStr;
}

export function decideRedirect(input: GuardInput): string | null {
  const { setupState, signedIn, mustChangePassword, path, search = "" } = input;
  if (setupState !== "claimed") return path === "/setup" ? null : "/setup";
  if (path === "/setup") return "/sign-in";
  if (isPublicPath(path)) return null;
  if (!signedIn) return `/sign-in?next=${encodeURIComponent(path + search)}`;
  if (mustChangePassword && path !== "/change-password") return "/change-password";
  return null;
}
