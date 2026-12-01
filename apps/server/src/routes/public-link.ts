/**
 * A project's public link, for its workspace (feature 014 contracts "Project public link"): every
 * member reads it, Viewers included, and only Admins turn it on, turn it off or replace it.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../http/context";
import { projectParams } from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { workspaceAccess } from "../permissions/workspace-access";
import {
  disablePublicLink,
  enablePublicLink,
  getPublicLink,
  type LinkContext,
  replacePublicLink,
} from "../repositories/share";

export const PublicLinkSchema = z
  .object({
    enabled: z.boolean(),
    /** The full `/share/{token}` address while the link is on. */
    url: z.string().nullable(),
    enabledAt: z.number().nullable(),
  })
  .openapi("PublicLink");

const PATH = "/api/workspaces/{id}/projects/{key}/public-link";

function linkContext(c: Context<AppEnv>): LinkContext {
  return { secretsKey: c.var.config.secretsKey, origin: new URL(c.req.url).origin };
}

const getRoute = createRoute({
  method: "get",
  path: PATH,
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: projectParams },
  responses: { 200: jsonContent(PublicLinkSchema), ...errorResponses(401, 404) },
});

// Generic, so each route keeps its literal method and path for the typed client.
const change = <M extends "put" | "delete" | "post", P extends string>(
  method: M,
  path: P,
  errors: number[],
) =>
  createRoute({
    method,
    path,
    middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
    request: { params: projectParams },
    responses: { 200: jsonContent(PublicLinkSchema), ...errorResponses(401, 403, ...errors) },
  });

export const publicLinkRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) =>
    c.json(
      await getPublicLink(c.env.DB, c.var.scope, c.req.valid("param").key, linkContext(c)),
      200,
    ),
  )
  .openapi(change("put", PATH, [404, 409]), async (c) =>
    c.json(
      await enablePublicLink(c.env.DB, c.var.scope, c.req.valid("param").key, linkContext(c)),
      200,
    ),
  )
  .openapi(change("delete", PATH, [404]), async (c) =>
    c.json(await disablePublicLink(c.env.DB, c.var.scope, c.req.valid("param").key), 200),
  )
  .openapi(change("post", `${PATH}/replace` as const, [404, 409]), async (c) =>
    c.json(
      await replacePublicLink(c.env.DB, c.var.scope, c.req.valid("param").key, linkContext(c)),
      200,
    ),
  );
