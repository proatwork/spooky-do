/** Workspaces (spec User Stories 1, 3, 5 and 6, contracts/http-api.md "Workspaces"). */
import { waitUntil } from "cloudflare:workers";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { autoJoinRoleSchema, workspaceNameSchema, workspaceRoleSchema } from "@ppm/shared";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { closeProjectSockets, pushToUser } from "../live/push";
import { requireDeploymentAdmin } from "../permissions/deployment-admin";
import { WORKSPACE_ROLES } from "../permissions/roles";
import { resolveScope, workspaceAccess } from "../permissions/workspace-access";
import { emailSender } from "../ports/email";
import {
  addMemberDirect,
  changeRole,
  isUniqueMemberConflict,
  listMembers,
  memberUserIds,
  removeMember,
} from "../repositories/members";
import { findUserById } from "../repositories/users";
import {
  activeNameTaken,
  createWorkspace,
  getWorkspace,
  isActiveNameConflict,
  listWorkspacesForUser,
  renameWorkspace,
  setArchived,
  setAutoJoin,
  type WorkspaceRow,
} from "../repositories/workspaces";

export const WorkspaceSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    archived: z.boolean(),
    autoJoinEnabled: z.boolean(),
    autoJoinRole: z.enum(["member", "viewer"]),
  })
  .openapi("Workspace");

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces",
  description:
    'List the workspaces you belong to, with your role in each. Start here: the other tools need a workspaceId from this list. Set archived to "true" to list archived workspaces instead.',
  middleware: [requireSession] as const,
  request: { query: z.object({ archived: z.enum(["true", "false"]).optional() }) },
  responses: {
    200: jsonContent(
      z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          role: z.enum(WORKSPACE_ROLES),
          archived: z.boolean(),
        }),
      ),
    ),
    ...errorResponses(401),
  },
});

const createWorkspaceRoute = createRoute({
  method: "post",
  path: "/api/workspaces",
  middleware: [requireSession, requireDeploymentAdmin] as const,
  request: {
    body: {
      content: { "application/json": { schema: z.object({ name: workspaceNameSchema }) } },
      required: true,
    },
  },
  responses: {
    201: jsonContent(z.object({ workspace: WorkspaceSchema }), "Created"),
    ...errorResponses(401, 403, 409, 422),
  },
});

const IdParam = z.object({ id: z.string() });

function toWorkspace(w: WorkspaceRow) {
  return {
    id: w.id,
    name: w.name,
    archived: w.archivedAt !== null,
    autoJoinEnabled: w.autoJoinEnabled,
    autoJoinRole: w.autoJoinRole,
  };
}

async function loadWorkspace(d1: D1Database, id: string): Promise<WorkspaceRow> {
  const w = await getWorkspace(d1, id);
  if (!w) throw new AppError("NOT_FOUND");
  return w;
}

const PatchBody = z.object({
  name: workspaceNameSchema.optional(),
  autoJoinEnabled: z.boolean().optional(),
  autoJoinRole: autoJoinRoleSchema.optional(),
});

const patchRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: IdParam,
    body: { content: { "application/json": { schema: PatchBody } }, required: true },
  },
  responses: {
    200: jsonContent(z.object({ workspace: WorkspaceSchema, notice: z.string().optional() })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const archiveRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/archive",
  middleware: [requireSession, requireDeploymentAdmin, workspaceAccess("admin")] as const,
  request: { params: IdParam },
  responses: {
    200: jsonContent(z.object({ workspace: WorkspaceSchema })),
    ...errorResponses(401, 403, 404),
  },
});

const restoreRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/restore",
  middleware: [requireSession, requireDeploymentAdmin, workspaceAccess("admin")] as const,
  request: { params: IdParam },
  responses: {
    200: jsonContent(z.object({ workspace: WorkspaceSchema })),
    ...errorResponses(401, 403, 404),
  },
});

const MemberSchema = z
  .object({
    userId: z.string(),
    name: z.string(),
    email: z.string(),
    image: z.string().nullable(),
    position: z.string().nullable(),
    role: workspaceRoleSchema,
    /** Feature 011: a plugin's own member, shown as "{plugin} (Plugin)", never picked. */
    robot: z.boolean(),
  })
  .openapi("Member");

const getRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}",
  description: "Get one workspace: its name, whether it's archived, and its settings.",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: IdParam },
  responses: {
    200: jsonContent(z.object({ workspace: WorkspaceSchema, notice: z.string().optional() })),
    ...errorResponses(401, 404),
  },
});

const membersRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/members",
  description:
    "List the people in a workspace with their user IDs and roles. Use the IDs to assign tasks (set_assignees, or assigneeIds in create_task).",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: IdParam },
  responses: { 200: jsonContent(z.array(MemberSchema)), ...errorResponses(401, 404) },
});

const addMemberRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/members",
  middleware: [
    requireSession,
    requireDeploymentAdmin,
    workspaceAccess("admin", { write: true }),
  ] as const,
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": { schema: z.object({ userId: z.string(), role: workspaceRoleSchema }) },
      },
      required: true,
    },
  },
  responses: {
    201: jsonContent(
      z.object({ member: z.object({ userId: z.string(), role: workspaceRoleSchema }) }),
      "Added",
    ),
    ...errorResponses(401, 403, 404, 409),
  },
});

const MemberParams = z.object({ id: z.string(), userId: z.string() });

const changeRoleRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/members/{userId}",
  middleware: [requireSession] as const,
  request: {
    params: MemberParams,
    body: {
      content: { "application/json": { schema: z.object({ role: workspaceRoleSchema }) } },
      required: true,
    },
  },
  responses: {
    200: jsonContent(
      z.object({ member: z.object({ userId: z.string(), role: workspaceRoleSchema }) }),
    ),
    ...errorResponses(401, 403, 404, 409),
  },
});

const removeMemberRoute = createRoute({
  method: "delete",
  path: "/api/workspaces/{id}/members/{userId}",
  middleware: [requireSession] as const,
  responses: { 204: { description: "Removed, or left" }, ...errorResponses(401, 403, 404, 409) },
  request: { params: MemberParams },
});

/** Feature 011 research R3: a plugin's member is managed only from Workspace → Plugins. */
function assertNotRobot(user: { robot: boolean }) {
  if (user.robot)
    throw new AppError("FORBIDDEN", undefined, undefined, "pluginErrors.ROBOT_MEMBER");
}

export const workspaceRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const p = c.var.principal;
    const { archived } = c.req.valid("query");
    const all = await listWorkspacesForUser(c.env.DB, p.userId, p.isDeploymentAdmin, {
      includeArchived: archived === "true",
    });
    return c.json(archived === "true" ? all.filter((w) => w.archived) : all, 200);
  })
  .openapi(createWorkspaceRoute, async (c) => {
    const { name } = c.req.valid("json");
    if (await activeNameTaken(c.env.DB, name)) throw new AppError("NAME_TAKEN");
    try {
      const w = await createWorkspace(c.env.DB, name, c.var.principal);
      return c.json(
        {
          workspace: {
            id: w.id,
            name: w.name,
            archived: false,
            autoJoinEnabled: w.autoJoinEnabled,
            autoJoinRole: w.autoJoinRole,
          },
        },
        201,
      );
    } catch (error) {
      if (isActiveNameConflict(error)) throw new AppError("NAME_TAKEN");
      throw error;
    }
  })
  .openapi(patchRoute, async (c) => {
    const body = c.req.valid("json");
    const scope = c.var.scope;
    const w = await loadWorkspace(c.env.DB, scope.workspaceId);
    if (body.name !== undefined && body.name !== w.name) {
      if (await activeNameTaken(c.env.DB, body.name, w.id)) throw new AppError("NAME_TAKEN");
      try {
        await renameWorkspace(c.env.DB, w.id, w.name, body.name, scope.actor);
      } catch (error) {
        if (isActiveNameConflict(error)) throw new AppError("NAME_TAKEN");
        throw error;
      }
      w.name = body.name;
    }
    const enabled = body.autoJoinEnabled ?? w.autoJoinEnabled;
    const role = body.autoJoinRole ?? w.autoJoinRole;
    if (enabled !== w.autoJoinEnabled || role !== w.autoJoinRole) {
      await setAutoJoin(c.env.DB, w, { enabled, role }, scope.actor);
      w.autoJoinEnabled = enabled;
      w.autoJoinRole = role;
    }
    // FR-021 edge case: without email, only Google or company-tenant Microsoft can auto-join.
    const notice =
      w.autoJoinEnabled && !emailSender().isConfigured()
        ? ("AUTO_JOIN_NEEDS_PROVIDER" as const)
        : undefined;
    return c.json({ workspace: toWorkspace(w), ...(notice ? { notice } : {}) }, 200);
  })
  .openapi(archiveRoute, async (c) => {
    const w = await loadWorkspace(c.env.DB, c.var.scope.workspaceId);
    if (w.archivedAt === null) {
      await setArchived(c.env.DB, w, true, c.var.scope.actor);
      w.archivedAt = Date.now();
      const env = c.env;
      const { userId: actorId, sessionId } = c.var.principal;
      waitUntil(
        memberUserIds(env.DB, w.id).then((ids) =>
          Promise.all(
            ids.map((uid) =>
              // Constitution X: the acting session doesn't get its own change back.
              pushToUser(
                env,
                uid,
                { type: "WORKSPACE_ARCHIVED", workspaceId: w.id },
                uid === actorId ? { excludeSessionId: sessionId } : {},
              ),
            ),
          ),
        ),
      );
    }
    return c.json({ workspace: toWorkspace(w) }, 200);
  })
  .openapi(restoreRoute, async (c) => {
    const w = await loadWorkspace(c.env.DB, c.var.scope.workspaceId);
    if (w.archivedAt !== null) {
      if (await activeNameTaken(c.env.DB, w.name, w.id)) throw new AppError("NAME_TAKEN");
      await setArchived(c.env.DB, w, false, c.var.scope.actor);
      w.archivedAt = null;
    }
    return c.json({ workspace: toWorkspace(w) }, 200);
  })
  .openapi(getRoute, async (c) => {
    const w = await loadWorkspace(c.env.DB, c.var.scope.workspaceId);
    const notice =
      w.autoJoinEnabled && !emailSender().isConfigured()
        ? ("AUTO_JOIN_NEEDS_PROVIDER" as const)
        : undefined;
    return c.json({ workspace: toWorkspace(w), ...(notice ? { notice } : {}) }, 200);
  })
  .openapi(membersRoute, async (c) => c.json(await listMembers(c.env.DB, c.var.scope), 200))
  .openapi(addMemberRoute, async (c) => {
    const { userId, role } = c.req.valid("json");
    const user = await findUserById(c.env.DB, userId);
    if (!user || user.banned || user.robot) throw new AppError("NOT_FOUND");
    try {
      await addMemberDirect(c.env.DB, c.var.scope, user, role);
    } catch (error) {
      if (isUniqueMemberConflict(error)) throw new AppError("ALREADY_MEMBER");
      throw error;
    }
    return c.json({ member: { userId, role } }, 201);
  })
  .openapi(changeRoleRoute, async (c) => {
    const { id, userId } = c.req.valid("param");
    const { role } = c.req.valid("json");
    const scope = await resolveScope(c, id, "admin", { write: true });
    const target = await findUserById(c.env.DB, userId);
    if (!target) throw new AppError("NOT_FOUND");
    assertNotRobot(target);
    const result = await changeRole(
      c.env.DB,
      scope,
      { userId, name: target.name, email: target.email },
      role,
    );
    if (!result.ok)
      throw new AppError(result.reason === "last_admin" ? "LAST_WORKSPACE_ADMIN" : "NOT_FOUND");
    if (result.from !== role) {
      const self = userId === scope.actor.userId;
      waitUntil(
        pushToUser(
          c.env,
          userId,
          { type: "ROLE_CHANGED", workspaceId: id, role },
          self ? { excludeSessionId: c.var.principal.sessionId } : {},
        ),
      );
    }
    return c.json({ member: { userId, role } }, 200);
  })
  .openapi(removeMemberRoute, async (c) => {
    const { id, userId } = c.req.valid("param");
    const self = userId === c.var.principal.userId;
    // Anyone may leave; removing someone else needs Admin.
    const scope = await resolveScope(c, id, self ? "viewer" : "admin", { write: true });
    const target = await findUserById(c.env.DB, userId);
    if (!target) throw new AppError("NOT_FOUND");
    assertNotRobot(target);
    const result = await removeMember(
      c.env.DB,
      scope,
      { userId, name: target.name, email: target.email },
      { bySelf: self },
    );
    if (!result.ok)
      throw new AppError(result.reason === "last_admin" ? "LAST_WORKSPACE_ADMIN" : "NOT_FOUND");
    const workspace = await getWorkspace(c.env.DB, id);
    waitUntil(
      pushToUser(
        c.env,
        userId,
        {
          type: "ACCESS_REVOKED",
          workspaceId: id,
          workspaceName: workspace?.name ?? "",
          byAdminName: scope.actor.name,
        },
        self ? { excludeSessionId: c.var.principal.sessionId } : {},
      ),
    );
    // Their project sockets in this workspace reconnect now, which checks access again.
    waitUntil(closeProjectSockets(c.env, userId, "all", id));
    return c.body(null, 204);
  });
