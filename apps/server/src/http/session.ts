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
import { mcpMayCall } from "../mcp/access";
import { bearerToken, MCP_RESOURCE_METADATA_PATH, verifyMcpToken } from "../mcp/token";
import { DEPLOYMENT_ADMIN_ROLE } from "../permissions/roles";
import { pluginBearer, pluginPrincipal } from "../plugins/principal";
import { scopeForRoute } from "../plugins/scopes";
import { findMcpConsent } from "../repositories/mcp";
import { type AppEnv, ensureAuth, type Principal } from "./context";
import { AppError } from "./errors";
import { assertPasswordChangeNotRequired } from "./must-change-password";

/** The user fields a principal is built from, as the session lookup and the MCP query read them. */
interface PrincipalUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
  position?: string | null;
  mustChangePassword?: boolean | number | null;
  theme?: string | null;
  accent?: string | null;
  digestFrequency?: string | null;
  timeZone?: string | null;
}

/**
 * The signed-in person, from the session cookie. Plugin tokens are never read here: only
 * `requireSession` accepts them, after the scope check (feature 011 research R5).
 */
export async function resolvePrincipal(c: Context<AppEnv>): Promise<Principal | null> {
  const auth = await ensureAuth(c);
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!result) return null;
  const user = result.user as typeof result.user & PrincipalUser & { banned?: boolean | null };
  if (user.banned) throw new AppError("ACCOUNT_DEACTIVATED");
  return principalFromUser(user, result.session.id);
}

function principalFromUser(user: PrincipalUser, sessionId: string): Principal {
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
    sessionId,
  };
}

/** Feature 013 research R3: an AI client's live updates come from this "session". */
const MCP_SESSION_PREFIX = "mcp:";

/**
 * Feature 013 research R3: the person an AI client acts for. The token check, then one query
 * for the person's consent to this client and the person. No consent (disconnected) or a
 * deactivated person gives null. Through MCP a deployment admin is an ordinary member (FR-003).
 */
export async function resolveMcpPrincipal(c: Context<AppEnv>): Promise<Principal | null> {
  const token = bearerToken(c.req.raw);
  if (!token || pluginBearer(c.req.raw)) return null;
  const claims = await verifyMcpToken(await ensureAuth(c), token, new URL(c.req.url).origin);
  if (!claims) return null;
  const row = await findMcpConsent(c.env.DB, claims.userId, claims.clientId);
  // A person who must set a new password does nothing else first (feature 001), through a client
  // either: the client is refused until they have.
  if (!row || row.banned || row.mustChangePassword) return null;
  return {
    ...principalFromUser(row, `${MCP_SESSION_PREFIX}${row.consentId}`),
    isDeploymentAdmin: false,
    mcp: { clientId: claims.clientId },
  };
}

/**
 * Feature 013 research R8: the principal a tool call hands to the API route it runs in process.
 * Keyed by the inner `Request` object, so no header carries it and a client can't forge it.
 */
const handoff = new WeakMap<Request, Principal>();

export function handOff(request: Request, principal: Principal): void {
  handoff.set(request, principal);
}

/** Whether this request came from a tool call (CSRF can't apply: no page made it). */
export function isHandedOff(request: Request): boolean {
  return handoff.has(request);
}

/**
 * Feature 013 research R6: requires an AI client's valid token at the MCP endpoint. Without one
 * the answer is 401 with the challenge that sends the client to sign in; MCP clients start the
 * OAuth flow only from a 401.
 */
export const mcpAuth = createMiddleware<AppEnv>(async (c, next) => {
  const principal = await resolveMcpPrincipal(c);
  if (!principal) return mcpChallenge(new URL(c.req.url).origin);
  c.set("principal", principal);
  await next();
});

/** RFC 9728 §5.1: where the client finds out how to sign in. */
export function mcpChallenge(origin: string): Response {
  return new Response(null, {
    status: 401,
    headers: {
      "www-authenticate": `Bearer resource_metadata="${origin}${MCP_RESOURCE_METADATA_PATH}"`,
      "access-control-expose-headers": "WWW-Authenticate",
    },
  });
}

/**
 * Requires a signed-in, active user, or a plugin's token (feature 011 research R4) for a route
 * its scopes open. Deny by default: a route closed to plugins, or unclassified, is refused.
 */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const handed = handoff.get(c.req.raw);
  if (handed) {
    if (!mcpMayCall(c.req.method, c.req.routePath)) throw new AppError("MCP_NOT_AVAILABLE");
    c.set("principal", handed);
    return next();
  }
  // Feature 013 research R3: an MCP token works only at /mcp; any other bearer is refused.
  if (bearerToken(c.req.raw) && !pluginBearer(c.req.raw)) throw new AppError("UNAUTHENTICATED");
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
