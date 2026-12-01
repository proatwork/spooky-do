/**
 * Per-IP rate limits (constitution VII: rate limiting always on, keyed by cf-connecting-ip). They
 * use Workers Rate Limiting bindings, which cost no D1 queries. Limits and periods live in
 * wrangler.jsonc (`ratelimits`).
 */
import type { Context } from "hono";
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

type KeyOf = (ip: string, path: string, c: Context<AppEnv>) => string;

function limiter(pick: (env: AppEnv["Bindings"]) => RateLimit, keyOf: KeyOf = byIpAndPath) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (UNLIMITED_PATHS.has(c.req.path)) return next();
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await pick(c.env).limit({ key: keyOf(ip, c.req.path, c) });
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
/**
 * Feature 013 research R8a: hosted AI clients call from their vendor's shared addresses, so
 * `/mcp` counts per person, after the token check (a bad token costs no query).
 */
export const mcpRateLimit = limiter(
  (env) => env.AUTH_RATE_LIMITER,
  (_ip, path, c) => `${path}:${c.var.principal.userId}`,
);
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
