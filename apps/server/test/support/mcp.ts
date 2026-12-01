/**
 * Feature 013 test helpers: an AI client registers, a signed-in person allows it, and the client
 * exchanges the code for tokens, through the real OAuth endpoints (no mocks, constitution XI).
 */
import { call, ORIGIN, req } from "./fixtures";

export const CLIENT_REDIRECT = "https://claude.ai/api/mcp/auth_callback";
export const MCP_URL = `${ORIGIN}/mcp`;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

export async function registerClient(name = "Claude"): Promise<string> {
  const res = await call(
    req("/api/auth/oauth2/register", {
      method: "POST",
      origin: null,
      body: {
        redirect_uris: [CLIENT_REDIRECT],
        token_endpoint_auth_method: "none",
        client_name: name,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
    }),
  );
  if (res.status !== 201) throw new Error(`register: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { client_id: string }).client_id;
}

/** The authorize redirect to the consent page, for a signed-in person. */
export async function authorize(
  clientId: string,
  cookie: string,
  challenge: string,
): Promise<Response> {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CLIENT_REDIRECT,
    scope: "ppm offline_access",
    state: "s",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: MCP_URL,
  });
  return call(req(`/api/auth/oauth2/authorize?${q}`, { cookie }));
}

export function consent(cookie: string, oauthQuery: string, accept = true): Promise<Response> {
  return call(
    req("/api/auth/oauth2/consent", {
      method: "POST",
      cookie,
      body: { accept, oauth_query: oauthQuery },
    }),
  );
}

export function tokenRequest(params: Record<string, string>): Request {
  return new Request(`${ORIGIN}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
}

export interface ConnectedClient {
  clientId: string;
  accessToken: string;
  refreshToken: string;
}

/** The whole flow: register, authorize, allow, exchange the code. */
export async function connectClient(cookie: string, name = "Claude"): Promise<ConnectedClient> {
  const clientId = await registerClient(name);
  const { verifier, challenge } = await pkcePair();
  const auth = await authorize(clientId, cookie, challenge);
  const consentQuery = new URL(auth.headers.get("location") ?? "", ORIGIN).search.slice(1);
  const allowed = (await (await consent(cookie, consentQuery)).json()) as { url?: string };
  const code = new URL(allowed.url ?? "", ORIGIN).searchParams.get("code");
  if (!code) throw new Error(`no code: ${JSON.stringify(allowed)}`);
  const res = await call(
    tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: CLIENT_REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      resource: MCP_URL,
    }),
  );
  const tokens = (await res.json()) as { access_token?: string; refresh_token?: string };
  if (!tokens.access_token || !tokens.refresh_token) throw new Error(JSON.stringify(tokens));
  return { clientId, accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
}

let rpcId = 0;

/** The JSON-RPC message in an MCP answer, whether sent as JSON or as one SSE event. */
export async function rpcResult<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text.includes("data: ")
    ? (text.split("\n").find((l) => l.startsWith("data: ")) ?? "").slice("data: ".length)
    : text;
  return JSON.parse(data) as T;
}

/** A JSON-RPC request to /mcp (2025-11-25 era). */
export function rpc(token: string | null, method: string, params: unknown = {}): Request {
  rpcId++;
  return mcpCall(token, { jsonrpc: "2.0", id: rpcId, method, params });
}

export const INITIALIZE_PARAMS = {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "test", version: "1" },
};

export interface ToolResult {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
}

/** Calls one tool and returns its result. */
export async function callTool(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const res = await call(rpc(token, "tools/call", { name, arguments: args }));
  const body = await rpcResult<{ result?: ToolResult; error?: unknown }>(res);
  if (!body.result) throw new Error(`tools/call ${name}: ${JSON.stringify(body)}`);
  return body.result;
}

/** A JSON-RPC call to /mcp with an access token. */
export function mcpCall(token: string | null, body: unknown): Request {
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request(MCP_URL, { method: "POST", headers, body: JSON.stringify(body) });
}
