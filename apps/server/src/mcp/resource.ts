/**
 * The MCP address as an OAuth resource (feature 013 research R6, R11). The provider issues a
 * token for a `resource` only when an `oauthResource` row names it, and the address depends on
 * the origin a client reached, so the row is written on first use per origin.
 */
import { clock } from "../ports/clock";
import { insertMcpResource } from "../repositories/mcp";
import { mcpResource } from "./token";

/** The resource's display name in the provider's tables. */
const RESOURCE_NAME = "MCP";

/** Origins whose row this isolate already wrote, so later requests cost no query. */
const ensured = new Set<string>();

/** The OAuth endpoints that resolve a `resource` (research R11). */
const RESOURCE_PATHS = new Set(["/api/auth/oauth2/authorize", "/api/auth/oauth2/token"]);

export function needsMcpResource(pathname: string): boolean {
  return RESOURCE_PATHS.has(pathname);
}

export async function ensureMcpResource(d1: D1Database, origin: string): Promise<void> {
  if (ensured.has(origin)) return;
  await insertMcpResource(d1, mcpResource(origin), RESOURCE_NAME, clock().now());
  ensured.add(origin);
}
