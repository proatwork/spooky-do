/**
 * better-auth answers with its own error codes. Our API promises `{ code, message, details? }`
 * with codes from packages/shared and sentences from the catalog (contracts/http-api.md), so
 * /api/auth error responses are translated here. Codes that are already ours pass through with
 * the catalog sentence.
 */
import { ERROR_STATUS, type ErrorCode } from "@ppm/shared";
import { errorBody } from "../http/errors";

const BETTER_AUTH_TO_OURS: Record<string, ErrorCode> = {
  INVALID_EMAIL_OR_PASSWORD: "INVALID_CREDENTIALS",
  INVALID_PASSWORD: "INVALID_CREDENTIALS",
  USER_NOT_FOUND: "INVALID_CREDENTIALS",
  BANNED_USER: "ACCOUNT_DEACTIVATED",
  PASSWORD_TOO_SHORT: "PASSWORD_TOO_SHORT",
  TOO_MANY_REQUESTS: "RATE_LIMITED",
  UNAUTHORIZED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
};

const STATUS_FALLBACK: Record<number, ErrorCode> = {
  400: "VALIDATION_FAILED",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  429: "RATE_LIMITED",
};

/** better-auth's own limiter doesn't say how long to wait; use its 10 s window as a floor. */
const DEFAULT_RETRY_SECONDS = 60;

function isOurCode(code: string): code is ErrorCode {
  return code in ERROR_STATUS;
}

export async function mapAuthErrorResponse(res: Response): Promise<Response> {
  if (res.ok || res.status < 400) return res;
  let body: { code?: string; message?: string; details?: Record<string, unknown> } = {};
  try {
    body = (await res.clone().json()) as typeof body;
  } catch {
    // Not JSON: fall back to the status.
  }
  const raw = body.code ?? "";
  const code: ErrorCode =
    (isOurCode(raw) ? raw : BETTER_AUTH_TO_OURS[raw]) ??
    STATUS_FALLBACK[res.status] ??
    "INTERNAL_ERROR";
  let details = body.details;
  let params: Record<string, unknown> | undefined;
  if (code === "RATE_LIMITED") {
    const retryAfterSeconds = Number(
      details?.retryAfterSeconds ?? res.headers.get("x-retry-after") ?? DEFAULT_RETRY_SECONDS,
    );
    details = { ...details, retryAfterSeconds };
    params = { minutes: Math.max(1, Math.ceil(retryAfterSeconds / 60)) };
  }
  if (code === "DOMAIN_NOT_ALLOWED" || code === "EMAIL_NOT_VERIFIED_FOR_LINK") params = details;
  const headers = new Headers(res.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  return new Response(JSON.stringify(errorBody(code, details, params)), {
    status: ERROR_STATUS[code],
    headers,
  });
}

/** better-auth's OAuth callback error codes (`?error=`) → ours, for the sign-in page. */
const CALLBACK_ERROR_TO_OURS: Record<string, ErrorCode> = {
  account_not_linked: "EMAIL_NOT_VERIFIED_FOR_LINK",
  signup_disabled: "NO_ACCESS",
  unable_to_create_user: "NO_ACCESS",
  NO_ACCESS: "NO_ACCESS",
  BANNED_USER: "ACCOUNT_DEACTIVATED",
  banned: "ACCOUNT_DEACTIVATED",
  DOMAIN_NOT_ALLOWED: "DOMAIN_NOT_ALLOWED",
};
/** Where callback errors land when the flow didn't name an error page. */
export const SIGN_IN_PATH = "/sign-in";
const DEFAULT_ERROR_PATH = "/api/auth/error";

/**
 * Rewrites a provider-callback error redirect so the browser lands on our sign-in page (or the
 * page the flow named) with one of our error codes (contracts/http-api.md callback row).
 */
export async function mapCallbackRedirect(
  res: Response,
  origin: string,
  context: { provider?: string; domains: () => Promise<string> },
): Promise<Response> {
  const location = res.headers.get("location");
  if (res.status < 300 || res.status >= 400 || !location) return res;
  const url = new URL(location, origin);
  const raw = url.searchParams.get("error");
  if (!raw) return res;
  const code = CALLBACK_ERROR_TO_OURS[raw] ?? (isOurCode(raw) ? raw : "NO_ACCESS");
  const target = new URL(url.pathname === DEFAULT_ERROR_PATH ? SIGN_IN_PATH : url.pathname, origin);
  target.search = url.search;
  target.searchParams.set("error", code);
  target.searchParams.delete("error_description");
  // The sign-in page's sentences name the provider and the company domains.
  if (code === "EMAIL_NOT_VERIFIED_FOR_LINK" && context.provider)
    target.searchParams.set("provider", context.provider);
  if (code === "DOMAIN_NOT_ALLOWED") target.searchParams.set("domains", await context.domains());
  const headers = new Headers(res.headers);
  headers.set(
    "location",
    target.origin === origin ? `${target.pathname}${target.search}` : SIGN_IN_PATH,
  );
  return new Response(null, { status: res.status, headers });
}
