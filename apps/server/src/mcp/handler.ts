/**
 * The MCP endpoint (feature 013 research R2, R8; contracts/mcp.md). Stateless: every request
 * builds a fresh server with the generated tools and the fixed instructions, for both the
 * 2025-11-25 (`initialize`) and 2026-07-28 (`server/discover`) protocol eras.
 */
import { createMcpHandler, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/server/validators/cf-worker";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../http/context";
import { mcpRateLimit } from "../http/rate-limit";
import { mcpAuth } from "../http/session";
import { t } from "../i18n";
import { API_INFO } from "../openapi/document";
import { type ApiFetch, callTool } from "./call";
import { mcpCors } from "./cors";
import { MCP_PATH } from "./token";
import { MCP_TOOLS } from "./tools.gen";

/** Workers can't compile validators at run time; this one interprets the schema. */
const validator = new CfWorkerJsonSchemaValidator();

function buildServer(c: Context<AppEnv>, apiFetch: ApiFetch): McpServer {
  const appName = c.var.config.appName;
  const server = new McpServer(
    { name: appName, version: API_INFO.version },
    { instructions: t("mcp.instructions", { app: appName }) },
  );
  const ctx = {
    origin: new URL(c.req.url).origin,
    principal: c.var.principal,
    clientIp: c.req.header("cf-connecting-ip") ?? null,
    env: c.env,
    executionCtx: c.executionCtx,
    apiFetch,
  };
  for (const spec of MCP_TOOLS) {
    server.registerTool(
      spec.name,
      {
        description: spec.description,
        inputSchema: fromJsonSchema<Record<string, unknown>>(spec.inputSchema, validator),
        annotations: spec.annotations,
      },
      (args: Record<string, unknown>) => callTool(spec, args, ctx),
    );
  }
  return server;
}

/** The `/mcp` routes; `apiFetch` is the app's own fetch, for tool calls run in process. */
export function mcpRoutes(apiFetch: ApiFetch) {
  return new Hono<AppEnv>()
    .use(MCP_PATH, mcpCors)
    .post(MCP_PATH, mcpAuth, mcpRateLimit, (c) =>
      createMcpHandler(() => buildServer(c, apiFetch)).fetch(c.req.raw),
    )
    .on(
      ["GET", "DELETE"],
      MCP_PATH,
      () => new Response("Method not allowed.", { status: 405, headers: { allow: "POST" } }),
    );
}
