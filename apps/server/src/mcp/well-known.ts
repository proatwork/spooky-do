/**
 * The discovery documents MCP clients read before signing in (feature 013 research R6,
 * contracts/mcp.md): RFC 9728 protected resource metadata for `/mcp`, and the provider's RFC 8414
 * authorization server metadata at the root, where clients look for an issuer with a path. Both
 * are public and readable from any page (`mcpCors`).
 */
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { Hono } from "hono";
import { AUTH_BASE_PATH, MCP_SCOPES } from "../auth/options";
import { type AppEnv, ensureAuth } from "../http/context";
import { mcpCors } from "./cors";
import { MCP_RESOURCE_METADATA_PATH, mcpIssuer, mcpResource } from "./token";

const WELL_KNOWN = "/.well-known/*";
const PROTECTED_RESOURCE_PATH = "/.well-known/oauth-protected-resource";
const AUTH_SERVER_PATH = "/.well-known/oauth-authorization-server";

export const wellKnownRoutes = new Hono<AppEnv>()
  .use(WELL_KNOWN, mcpCors)
  .get(PROTECTED_RESOURCE_PATH, (c) => protectedResource(c.req.url))
  .get(MCP_RESOURCE_METADATA_PATH, (c) => protectedResource(c.req.url))
  .get(`${AUTH_SERVER_PATH}${AUTH_BASE_PATH}`, async (c) => authServer(c.req.raw, c))
  .get(AUTH_SERVER_PATH, async (c) => authServer(c.req.raw, c));

function protectedResource(url: string): Response {
  const origin = new URL(url).origin;
  return Response.json({
    resource: mcpResource(origin),
    authorization_servers: [mcpIssuer(origin)],
    scopes_supported: [...MCP_SCOPES],
    bearer_methods_supported: ["header"],
  });
}

async function authServer(
  request: Request,
  c: Parameters<typeof ensureAuth>[0],
): Promise<Response> {
  const res = await oauthProviderAuthServerMetadata(await ensureAuth(c))(request);
  // better-auth has no fixed base URL (it trusts each request's own origin), so the helper
  // answers with paths; clients need absolute endpoints under the issuer (RFC 8414 §2).
  const issuer = mcpIssuer(new URL(request.url).origin);
  const metadata = (await res.json()) as Record<string, unknown>;
  const absolute = Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => [
      key,
      typeof value === "string" && value.startsWith("/") ? `${issuer}${value}` : value,
    ]),
  );
  return Response.json({ ...absolute, issuer }, { status: res.status });
}
