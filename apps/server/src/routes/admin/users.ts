/** Deployment administration of users (spec User Stories 3, 7 and 8). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { passwordSchema } from "@ppm/shared";
import { passwordHasher } from "../../auth/password";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { closeUserSessions, pushToUser } from "../../live/push";
import { requireDeploymentAdmin } from "../../permissions/deployment-admin";
import { clock } from "../../ports/clock";
import {
  adminResetPassword,
  deactivateUser,
  endSessions,
  findUserWithRole,
  listUsers,
  reactivateUser,
  setDeploymentAdmin,
} from "../../repositories/users";

const AdminUserSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    status: z.enum(["active", "deactivated"]),
    isDeploymentAdmin: z.boolean(),
    workspaces: z.array(z.object({ id: z.string(), name: z.string(), role: z.string() })),
    sessionCount: z.number(),
  })
  .openapi("AdminUser");

const listRoute = createRoute({
  method: "get",
  path: "/api/admin/users",
  middleware: [requireSession, requireDeploymentAdmin] as const,
  request: {
    query: z.object({
      query: z.string().max(100).optional(),
      cursor: z.string().max(320).optional(),
    }),
  },
  responses: {
    200: jsonContent(
      z.object({ users: z.array(AdminUserSchema), nextCursor: z.string().nullable() }),
    ),
    ...errorResponses(401, 403),
  },
});

const guard = [requireSession, requireDeploymentAdmin];
const UserParam = z.object({ id: z.string() });

const deactivateRoute = createRoute({
  method: "post",
  path: "/api/admin/users/{id}/deactivate",
  middleware: guard,
  request: { params: UserParam },
  responses: {
    200: jsonContent(z.object({ sessionsEnded: z.number() })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const reactivateRoute = createRoute({
  method: "post",
  path: "/api/admin/users/{id}/reactivate",
  middleware: guard,
  request: { params: UserParam },
  responses: { 204: { description: "Reactivated" }, ...errorResponses(401, 403, 404) },
});

const revokeRoute = createRoute({
  method: "post",
  path: "/api/admin/users/{id}/sessions/revoke",
  middleware: guard,
  request: { params: UserParam },
  responses: {
    200: jsonContent(z.object({ sessionsEnded: z.number() })),
    ...errorResponses(401, 403, 404),
  },
});

const passwordRoute = createRoute({
  method: "post",
  path: "/api/admin/users/{id}/password",
  middleware: guard,
  request: {
    params: UserParam,
    body: {
      content: { "application/json": { schema: z.object({ temporaryPassword: passwordSchema }) } },
      required: true,
    },
  },
  responses: {
    204: { description: "Set; sessions ended; a new password is required at next sign-in" },
    ...errorResponses(401, 403, 404, 422),
  },
});

const AdminParam = z.object({ userId: z.string() });

const grantRoute = createRoute({
  method: "put",
  path: "/api/admin/deployment-admins/{userId}",
  middleware: guard,
  request: { params: AdminParam },
  responses: { 204: { description: "Granted" }, ...errorResponses(401, 403, 404) },
});

const revokeAdminRoute = createRoute({
  method: "delete",
  path: "/api/admin/deployment-admins/{userId}",
  middleware: guard,
  request: { params: AdminParam },
  responses: { 204: { description: "Revoked" }, ...errorResponses(401, 403, 404, 409) },
});

async function loadUser(d1: D1Database, id: string) {
  const user = await findUserWithRole(d1, id);
  // Feature 011 research R3: robots aren't people; they're managed from Plugins.
  if (!user || user.robot) throw new AppError("NOT_FOUND");
  return user;
}

export const adminUserRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const { query, cursor } = c.req.valid("query");
    return c.json(await listUsers(c.env.DB, { query, cursor, now: clock().now() }), 200);
  })
  .openapi(deactivateRoute, async (c) => {
    const user = await loadUser(c.env.DB, c.req.valid("param").id);
    if (user.banned) return c.json({ sessionsEnded: 0 }, 200);
    const result = await deactivateUser(c.env.DB, user, c.var.principal);
    if (result === "last_admin") throw new AppError("LAST_DEPLOYMENT_ADMIN");
    await pushToUser(c.env, user.id, { type: "ACCOUNT_DEACTIVATED" });
    await closeUserSessions(c.env, user.id, "all");
    return c.json({ sessionsEnded: result }, 200);
  })
  .openapi(reactivateRoute, async (c) => {
    const user = await loadUser(c.env.DB, c.req.valid("param").id);
    if (user.banned) await reactivateUser(c.env.DB, user, c.var.principal);
    return c.body(null, 204);
  })
  .openapi(revokeRoute, async (c) => {
    const user = await loadUser(c.env.DB, c.req.valid("param").id);
    const sessionsEnded = await endSessions(c.env.DB, user, c.var.principal);
    await pushToUser(c.env, user.id, { type: "SESSIONS_ENDED", sessionIds: "all" });
    await closeUserSessions(c.env, user.id, "all");
    return c.json({ sessionsEnded }, 200);
  })
  .openapi(passwordRoute, async (c) => {
    const user = await loadUser(c.env.DB, c.req.valid("param").id);
    const { temporaryPassword } = c.req.valid("json");
    await adminResetPassword(
      c.env.DB,
      user,
      await passwordHasher.hash(temporaryPassword),
      c.var.principal,
    );
    await pushToUser(c.env, user.id, { type: "SESSIONS_ENDED", sessionIds: "all" });
    await closeUserSessions(c.env, user.id, "all");
    return c.body(null, 204);
  })
  .openapi(grantRoute, async (c) => {
    const user = await loadUser(c.env.DB, c.req.valid("param").userId);
    if (user.banned) throw new AppError("NOT_FOUND");
    if (user.role !== "deployment_admin")
      await setDeploymentAdmin(c.env.DB, user, true, c.var.principal);
    return c.body(null, 204);
  })
  .openapi(revokeAdminRoute, async (c) => {
    const user = await loadUser(c.env.DB, c.req.valid("param").userId);
    if (user.role === "deployment_admin") {
      if ((await setDeploymentAdmin(c.env.DB, user, false, c.var.principal)) === "last_admin") {
        throw new AppError("LAST_DEPLOYMENT_ADMIN");
      }
    }
    return c.body(null, 204);
  });
