/**
 * Per-IP rate limits (constitution VII: rate limiting always on, keyed by cf-connecting-ip). They
 * use Workers Rate Limiting bindings, which cost no D1 queries. Limits and periods live in
 * wrangler.jsonc (`ratelimits`).
 */
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./context";
import { AppError } from "./errors";

/** Matches the bindings' `period` in wrangler.jsonc. */
export const RATE_LIMIT_PERIOD_SECONDS = 60;
const SECONDS_PER_MINUTE = 60;

/** Reading the session happens on every page load; it isn't a credential-guessing surface. */
const UNLIMITED_PATHS = new Set(["/api/auth/get-session", "/api/auth/ok"]);

/** By default a limit counts per IP and path. */
const byIpAndPath = (ip: string, path: string) => `${ip}:${path}`;

function limiter(pick: (env: AppEnv["Bindings"]) => RateLimit, keyOf = byIpAndPath) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (UNLIMITED_PATHS.has(c.req.path)) return next();
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await pick(c.env).limit({ key: keyOf(ip, c.req.path) });
    if (!success) {
      throw new AppError(
        "RATE_LIMITED",
        { retryAfterSeconds: RATE_LIMIT_PERIOD_SECONDS },
        { minutes: Math.ceil(RATE_LIMIT_PERIOD_SECONDS / SECONDS_PER_MINUTE) },
      );
    }
    await next();
  });
}

/** Coarse flood guard on sign-in and invitation acceptance. */
export const authRateLimit = limiter((env) => env.AUTH_RATE_LIMITER);
/** Tight limit on the setup code and current-password checks. */
export const sensitiveRateLimit = limiter((env) => env.SENSITIVE_RATE_LIMITER);
/**
 * Public links (feature 014 research R7): per IP only, since every token is its own path and a
 * per-path key wouldn't slow anyone down.
 */
export const shareRateLimit = limiter(
  (env) => env.SHARE_RATE_LIMITER,
  (ip) => ip,
);
