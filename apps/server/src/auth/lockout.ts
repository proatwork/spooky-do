/**
 * Lockout hooks on email sign-in (research R8). `before` refuses a locked account+address pair;
 * `after` counts failures and clears the pair on success. Unknown emails are counted the same
 * way, so the lockout never reveals whether an account exists (FR-008).
 */
import { APIError, getIP } from "better-auth/api";
import { errorMessage } from "../i18n";
import { clock } from "../ports/clock";
import {
  type AttemptKey,
  clearAttempts,
  lockedForMs,
  recordFailure,
} from "../repositories/login-attempts";

export const SIGN_IN_EMAIL_PATH = "/sign-in/email";
const MS_PER_MINUTE = 60_000;
/** Without a client IP (only in tests or misconfigured proxies), all such requests share a key. */
const UNKNOWN_IP = "unknown";

interface HookContext {
  path?: string;
  body?: { email?: unknown };
  request?: Request;
  headers?: Headers;
  context: { options: Parameters<typeof getIP>[1]; returned?: unknown };
}

function keyFor(ctx: HookContext): AttemptKey | null {
  const email = ctx.body?.email;
  if (typeof email !== "string") return null;
  const source = ctx.request ?? ctx.headers;
  const ip = (source && getIP(source, ctx.context.options)) || UNKNOWN_IP;
  return { emailLower: email.trim().toLowerCase(), ip };
}

export function rateLimitedError(remainingMs: number): APIError {
  const minutes = Math.max(1, Math.ceil(remainingMs / MS_PER_MINUTE));
  return new APIError("TOO_MANY_REQUESTS", {
    code: "RATE_LIMITED",
    message: errorMessage("RATE_LIMITED", { minutes }),
    details: { retryAfterSeconds: Math.ceil(remainingMs / 1000) },
  });
}

export async function lockoutBefore(d1: D1Database, ctx: HookContext): Promise<void> {
  if (ctx.path !== SIGN_IN_EMAIL_PATH) return;
  const key = keyFor(ctx);
  if (!key) return;
  const remaining = await lockedForMs(d1, key, clock().now());
  if (remaining > 0) throw rateLimitedError(remaining);
}

function isInvalidCredentials(returned: unknown): boolean {
  if (!(returned instanceof APIError)) return false;
  const code = (returned.body as { code?: string } | undefined)?.code;
  return code === "INVALID_EMAIL_OR_PASSWORD" || returned.statusCode === 401;
}

export async function lockoutAfter(d1: D1Database, ctx: HookContext): Promise<void> {
  if (ctx.path !== SIGN_IN_EMAIL_PATH) return;
  const key = keyFor(ctx);
  if (!key) return;
  const returned = ctx.context.returned;
  if (isInvalidCredentials(returned)) {
    await recordFailure(d1, key, clock().now());
  } else if (!(returned instanceof APIError)) {
    await clearAttempts(d1, key);
  }
}
