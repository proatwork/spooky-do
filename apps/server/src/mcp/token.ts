/**
 * The access-token check for AI clients (feature 013 research R3, R5, R11). It verifies the JWT
 * with better-auth's OAuth provider (signature against the JWKS it caches in process, issuer,
 * audience, expiry) and resolves no principal: `http/session.ts` does that.
 */
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import type { Auth } from "../auth/instance";
import { AUTH_BASE_PATH } from "../auth/options";

/** The MCP endpoint's path; with the request's origin it is the token's audience (R6). */
export const MCP_PATH = "/mcp";
/** RFC 9728: the protected resource metadata for the MCP endpoint (R6). */
export const MCP_RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

export function mcpResource(origin: string): string {
  return `${origin}${MCP_PATH}`;
}

export function mcpIssuer(origin: string): string {
  return `${origin}${AUTH_BASE_PATH}`;
}

/** The person and the client a valid token names. */
export interface McpTokenClaims {
  userId: string;
  clientId: string;
}

type Verifier = ReturnType<ReturnType<typeof oauthProviderResourceClient<Auth>>["getActions"]>;
const verifiers = new WeakMap<Auth, Verifier>();

function verifierFor(auth: Auth): Verifier {
  let verifier = verifiers.get(auth);
  if (!verifier) {
    verifier = oauthProviderResourceClient(auth).getActions();
    verifiers.set(auth, verifier);
  }
  return verifier;
}

/** The `Authorization: Bearer` value, if any. */
export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice("bearer ".length).trim();
  return token.length > 0 ? token : null;
}

/** The claims of a valid token for this origin's MCP address, or null. */
export async function verifyMcpToken(
  auth: Auth,
  token: string,
  origin: string,
): Promise<McpTokenClaims | null> {
  try {
    const payload = await verifierFor(auth).verifyBearerToken(token, {
      verifyOptions: { audience: mcpResource(origin), issuer: mcpIssuer(origin) },
    });
    const clientId = payload.client_id ?? payload.azp;
    if (typeof payload.sub !== "string" || typeof clientId !== "string") return null;
    return { userId: payload.sub, clientId };
  } catch {
    return null;
  }
}
