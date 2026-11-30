/**
 * The single principal middleware (constitution VII): one lookup of the better-auth session per
 * request (the same lookup as `GET /api/auth/get-session`; the cookie cache is off), and one
 * place that turns it into a Principal.
 */

import {
  accentSchema,
  DEFAULT_ACCENT,
  DEFAULT_DIGEST_FREQUENCY,
  DEFAULT_THEME,
  DIGEST_FREQUENCIES,
  type DigestFrequency,
  themeSchema,
} from "@ppm/shared";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { DEPLOYMENT_ADMIN_ROLE } from "../permissions/roles";
import { pluginBearer, pluginPrincipal } from "../plugins/principal";
import { scopeForRoute } from "../plugins/scopes";
import { type AppEnv, ensureAuth, type Principal } from "./context";
import { AppError } from "./errors";
import { assertPasswordChangeNotRequired } from "./must-change-password";

/**
 * The signed-in person, from the session cookie. Plugin tokens are never read here: only
 * `requireSession` accepts them, after the scope check (feature 011 research R5).
 */
export async function resolvePrincipal(c: Context<AppEnv>): Promise<Principal | null> {
  const auth = await ensureAuth(c);
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!result) return null;
  const user = result.user as typeof result.user & {
    role?: string | null;
    banned?: boolean | null;
    position?: string | null;
    mustChangePassword?: boolean | null;
    theme?: string | null;
    accent?: string | null;
    digestFrequency?: string | null;
    timeZone?: string | null;
  };
  if (user.banned) throw new AppError("ACCOUNT_DEACTIVATED");
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    position: user.position ?? null,
    isDeploymentAdmin: user.role === DEPLOYMENT_ADMIN_ROLE,
    mustChangePassword: Boolean(user.mustChangePassword),
    // The CHECK lists make other values impossible; the fallbacks only satisfy the types.
    appearance: {
      theme: themeSchema.catch(DEFAULT_THEME).parse(user.theme),
      accent: accentSchema.catch(DEFAULT_ACCENT).parse(user.accent),
    },
    // Feature 007: with the session, so digest settings cost no extra query.
    digest: {
      frequency: (DIGEST_FREQUENCIES as readonly string[]).includes(user.digestFrequency ?? "")
        ? (user.digestFrequency as DigestFrequency)
        : DEFAULT_DIGEST_FREQUENCY,
      timeZone: user.timeZone ?? null,
    },
    sessionId: result.session.id,
  };
}

/**
 * Requires a signed-in, active user, or a plugin's token (feature 011 research R4) for a route
 * its scopes open. Deny by default: a route closed to plugins, or unclassified, is refused.
 */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = pluginBearer(c.req.raw);
  if (token) {
    const scope = scopeForRoute(c.req.method, c.req.routePath);
    const principal = await pluginPrincipal(c, token);
    if (scope === null || !principal.plugin?.scopes.includes(scope)) {
      throw new AppError("FORBIDDEN", undefined, undefined, "pluginErrors.FORBIDDEN");
    }
    c.set("principal", principal);
    return next();
  }
  const principal = await resolvePrincipal(c);
  if (!principal) throw new AppError("UNAUTHENTICATED");
  assertPasswordChangeNotRequired(principal.mustChangePassword, c.req.method, c.req.path);
  c.set("principal", principal);
  await next();
});
