/**
 * Connected apps and the consent page's view of a client (feature 013 contracts/http-api.md
 * "MCP", research R10). Closed to plugins and to AI clients: only the person, in the app.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import {
  consentInfo,
  disconnectMcpClient,
  hasAnyWorkspace,
  listMcpClients,
} from "../repositories/mcp";

const McpClientSchema = z
  .object({
    clientId: z.string(),
    name: z.string(),
    redirectHost: z.string(),
    connectedAt: z.number(),
  })
  .openapi("McpClient");

const listRoute = createRoute({
  method: "get",
  path: "/api/me/mcp-clients",
  middleware: [requireSession] as const,
  responses: {
    200: jsonContent(z.object({ clients: z.array(McpClientSchema) })),
    ...errorResponses(401),
  },
});

const disconnectRoute = createRoute({
  method: "delete",
  path: "/api/me/mcp-clients/{clientId}",
  middleware: [requireSession] as const,
  request: { params: z.object({ clientId: z.string() }) },
  responses: { 204: { description: "Disconnected" }, ...errorResponses(401, 404) },
});

const consentRoute = createRoute({
  method: "get",
  path: "/api/me/oauth/consent",
  middleware: [requireSession] as const,
  request: { query: z.object({ client_id: z.string() }) },
  responses: {
    200: jsonContent(z.object({ name: z.string(), redirectHost: z.string() })),
    ...errorResponses(401, 403, 404, 422),
  },
});

/**
 * US1 scenario 3: a person in no workspace can't allow a client; it would have nothing to work
 * with. Runs before the provider's consent endpoint, after `requireSession`.
 */
export const requireWorkspaceToConsent = createMiddleware<AppEnv>(async (c, next) => {
  if (!(await hasAnyWorkspace(c.env.DB, c.var.principal.userId))) {
    throw new AppError("NO_WORKSPACE");
  }
  await next();
});

export const meMcpRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const clients = await listMcpClients(c.env.DB, c.var.principal.userId);
    return c.json({ clients }, 200);
  })
  .openapi(disconnectRoute, async (c) => {
    const { clientId } = c.req.valid("param");
    if (!(await disconnectMcpClient(c.env.DB, c.var.principal.userId, clientId))) {
      throw new AppError("NOT_FOUND");
    }
    return c.body(null, 204);
  })
  .openapi(consentRoute, async (c) => {
    const { client_id } = c.req.valid("query");
    const info = await consentInfo(c.env.DB, c.var.principal.userId, client_id);
    if (!info.client) throw new AppError("NOT_FOUND");
    if (!info.hasWorkspace) throw new AppError("NO_WORKSPACE");
    return c.json(info.client, 200);
  });
