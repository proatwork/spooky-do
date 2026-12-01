/**
 * Feature 013 T007 (FR-006, FR-011; research R4): every API route is classified for AI clients,
 * and the closed list holds administration, archiving, deleting, removing and file content.
 */
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { MCP_ROUTES, mcpMayCall } from "../../src/mcp/access";
import { buildOpenApiDocument } from "../../src/openapi/document";
import { auth } from "../support/fixtures";

async function ourRoutes(): Promise<string[]> {
  const doc = (await buildOpenApiDocument(app, await auth())) as {
    paths: Record<string, Record<string, unknown>>;
  };
  return Object.entries(doc.paths)
    .filter(([path]) => !path.startsWith("/api/auth/"))
    .flatMap(([path, item]) => Object.keys(item).map((m) => `${m.toUpperCase()} ${path}`));
}

describe("MCP route map (T007)", () => {
  it("classifies every API route for AI clients (deny by default)", async () => {
    const routes = await ourRoutes();
    const unclassified = routes.filter((r) => !(r in MCP_ROUTES));
    expect(unclassified, "classify these routes in src/mcp/access.ts").toEqual([]);
    const stale = Object.keys(MCP_ROUTES).filter((r) => !routes.includes(r));
    expect(stale, "routes in src/mcp/access.ts that no longer exist").toEqual([]);
  });

  it("keeps administration, archiving, deleting and file content closed", () => {
    const open = Object.entries(MCP_ROUTES)
      .filter(([, tool]) => tool !== null)
      .map(([route]) => route);
    expect(open.filter((r) => r.includes("/api/admin/"))).toEqual([]);
    expect(open.filter((r) => /\/archive$/.test(r) && r.startsWith("POST"))).toEqual([]);
    expect(open.filter((r) => r.includes("/attachments/"))).toEqual([]);
    expect(open.filter((r) => /\/(invitations|plugins|installations|templates)/.test(r))).toEqual(
      [],
    );
    expect(MCP_ROUTES["DELETE /api/workspaces/{id}/comments/{commentId}"]).toBeNull();
    expect(MCP_ROUTES["POST /api/workspaces/{id}/tasks/{ref}/restore"]).toBe("restore_task");
  });

  it("gives every open route a unique snake_case tool name", () => {
    const tools = Object.values(MCP_ROUTES).filter((t): t is string => t !== null);
    expect(new Set(tools).size).toBe(tools.length);
    expect(tools.filter((t) => !/^[a-z][a-z_]{2,63}$/.test(t))).toEqual([]);
  });

  it("reads Hono's route paths and refuses unknown routes", () => {
    expect(mcpMayCall("get", "/api/workspaces/:id/tasks/:ref")).toBe(true);
    expect(mcpMayCall("POST", "/api/workspaces/:id/tasks/:ref/archive")).toBe(false);
    expect(mcpMayCall("GET", "/api/not-a-route")).toBe(false);
  });
});
