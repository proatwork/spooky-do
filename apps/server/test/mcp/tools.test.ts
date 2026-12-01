/**
 * `pnpm mcp:check` / `pnpm mcp:generate` (feature 013 T020–T021, SC-005; research R7): the
 * committed src/mcp/tools.gen.ts must match what the OpenAPI document and the route map produce.
 * Locally a change rewrites the file for review; in CI (`CI=true`) any drift fails.
 */
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { MCP_ROUTES } from "../../src/mcp/access";
import { argumentName, generateTools, toolsSource } from "../../src/mcp/generate";
import { buildOpenApiDocument } from "../../src/openapi/document";
import { auth } from "../support/fixtures";

async function tools() {
  return generateTools(await buildOpenApiDocument(app, await auth()), MCP_ROUTES);
}

describe("generated MCP tools (SC-005)", () => {
  it("matches the committed tools file", async () => {
    await expect(toolsSource(await tools())).toMatchFileSnapshot("../../src/mcp/tools.gen.ts");
  });

  it("has one tool for every open route, each with a description", async () => {
    const generated = await tools();
    const open = Object.values(MCP_ROUTES).filter((t) => t !== null);
    expect(generated.map((t) => t.name)).toEqual(open);
    expect(generated.filter((t) => t.description.length < 20).map((t) => t.name)).toEqual([]);
  });

  it("names path arguments after what they point to", () => {
    expect(argumentName("/api/workspaces/{id}/tasks/{ref}", "id")).toBe("workspaceId");
    expect(argumentName("/api/me/notifications/{id}/read", "id")).toBe("notificationId");
    expect(argumentName("/api/workspaces/{id}/tasks/{ref}", "ref")).toBe("ref");
  });

  it("refuses an open route without a description", () => {
    const doc = { paths: { "/api/x": { get: {} } }, components: { schemas: {} } };
    expect(() => generateTools(doc, { "GET /api/x": "get_x" })).toThrow(/needs a description/);
  });

  it("refuses an open route missing from the document", () => {
    const doc = { paths: {}, components: { schemas: {} } };
    expect(() => generateTools(doc, { "GET /api/x": "get_x" })).toThrow(/not in the OpenAPI/);
  });
});
