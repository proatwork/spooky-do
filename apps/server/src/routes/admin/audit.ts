/**
 * The audit log (spec FR-024). Deployment admins see every entry; a workspace admin may ask for
 * their own workspace's entries only.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { resolveScope } from "../../permissions/workspace-access";
import { decodeAuditCursor, listAudit } from "../../repositories/audit";

const EntrySchema = z
  .object({
    id: z.string(),
    at: z.number(),
    action: z.string(),
    actor: z
      .object({
        id: z.string().nullable(),
        name: z.string().optional(),
        email: z.string().optional(),
      })
      .nullable(),
    target: z.object({
      type: z.string(),
      id: z.string().nullable(),
      snapshot: z.record(z.string(), z.unknown()),
    }),
    workspaceId: z.string().nullable(),
    details: z.record(z.string(), z.unknown()),
  })
  .openapi("AuditEntry");

const route = createRoute({
  method: "get",
  path: "/api/admin/audit",
  middleware: [requireSession] as const,
  request: {
    query: z.object({ workspaceId: z.string().optional(), cursor: z.string().max(512).optional() }),
  },
  responses: {
    200: jsonContent(
      z.object({ entries: z.array(EntrySchema), nextCursor: z.string().nullable() }),
    ),
    ...errorResponses(401, 403),
  },
});

export const adminAuditRoutes = new OpenAPIHono<AppEnv>().openapi(route, async (c) => {
  const { workspaceId, cursor } = c.req.valid("query");
  if (!c.var.principal.isDeploymentAdmin) {
    if (!workspaceId) throw new AppError("FORBIDDEN");
    try {
      await resolveScope(c, workspaceId, "admin");
    } catch {
      throw new AppError("FORBIDDEN");
    }
  }
  const parsed = cursor ? decodeAuditCursor(cursor) : null;
  return c.json(
    await listAudit(c.env.DB, { ...(workspaceId ? { workspaceId } : {}), cursor: parsed }),
    200,
  );
});
