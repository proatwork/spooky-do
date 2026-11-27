/**
 * `GET /ws/user`: upgrades to the person's live channel (contracts/live-channel.md). The Worker
 * checks the session and the Origin before anything reaches the Durable Object, so a refused
 * upgrade never creates one.
 */
import { Hono } from "hono";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { resolvePrincipal } from "../http/session";
import { USER_ID_HEADER } from "../live/ProjectHub";
import { SESSION_ID_HEADER } from "../live/UserChannel";
import { resolveScope } from "../permissions/workspace-access";
import { projectIdInWorkspace } from "../repositories/projects";

export const wsRoutes = new Hono<AppEnv>()
  /**
   * `GET /ws/project/{workspaceId}/{projectId}` (feature 003 contracts/live-channel.md): the
   * project's live hub, for anyone who can see the workspace. Three queries: the session, the
   * workspace access check and the project's existence in that workspace.
   */
  .get("/ws/project/:workspaceId/:projectId", async (c) => {
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      return c.text("Expected a WebSocket upgrade", 426);
    }
    if (c.req.header("origin") !== new URL(c.req.url).origin) throw new AppError("FORBIDDEN");
    const principal = await resolvePrincipal(c);
    if (!principal) throw new AppError("UNAUTHENTICATED");
    c.set("principal", principal);
    const scope = await resolveScope(c, c.req.param("workspaceId"), "viewer");
    const projectId = c.req.param("projectId");
    if (!(await projectIdInWorkspace(c.env.DB, scope, projectId))) throw new AppError("NOT_FOUND");
    c.executionCtx.waitUntil(
      c.env.USER_CHANNEL.getByName(principal.userId).joinedProject(projectId, scope.workspaceId),
    );
    const headers = new Headers({
      upgrade: "websocket",
      [SESSION_ID_HEADER]: principal.sessionId,
      [USER_ID_HEADER]: principal.userId,
    });
    return c.env.PROJECT_HUB.getByName(projectId).fetch(new Request(c.req.url, { headers }));
  })
  .get("/ws/user", async (c) => {
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      return c.text("Expected a WebSocket upgrade", 426);
    }
    if (c.req.header("origin") !== new URL(c.req.url).origin) throw new AppError("FORBIDDEN");
    const principal = await resolvePrincipal(c);
    if (!principal) throw new AppError("UNAUTHENTICATED");
    const headers = new Headers({ upgrade: "websocket", [SESSION_ID_HEADER]: principal.sessionId });
    return c.env.USER_CHANNEL.getByName(principal.userId).fetch(
      new Request(c.req.url, { headers }),
    );
  });
