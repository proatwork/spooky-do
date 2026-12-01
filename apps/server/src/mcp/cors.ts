/**
 * Feature 013: CORS for browser-based MCP clients (an inspector, a web client). The MCP endpoint
 * and the discovery documents carry no cookies; only a bearer token authenticates, so any
 * origin may call them. Hono's middleware also answers the preflight.
 */
import { cors } from "hono/cors";

/** How long a browser may reuse a preflight answer. */
const PREFLIGHT_MAX_AGE_SECONDS = 24 * 60 * 60;

export const mcpCors = cors({
  origin: "*",
  allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowHeaders: ["authorization", "content-type", "mcp-protocol-version", "last-event-id"],
  exposeHeaders: ["WWW-Authenticate"],
  maxAge: PREFLIGHT_MAX_AGE_SECONDS,
});
