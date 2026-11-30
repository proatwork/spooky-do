/**
 * Workspace access (constitution VI, spec FR-016 and FR-016a). Builds the WorkspaceScope that
 * every repository call on workspace data requires.
 * - Non-members get NOT_FOUND, so a workspace's existence never leaks.
 * - Deployment admins are Admin everywhere without a member row.
 * - Members below `minRole` get FORBIDDEN.
 * - Writes to an archived workspace get WORKSPACE_ARCHIVED (FR-009).
 */
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { getWorkspaceAndMembership } from "../repositories/members";
import type { WorkspaceScope } from "../repositories/scope";
import { WORKSPACE_ROLE_RANK, type WorkspaceRole } from "./roles";

export interface WorkspaceAccessOptions {
  /** Route parameter that holds the workspace ID. */
  param?: string;
  /** A write: refused with WORKSPACE_ARCHIVED while the workspace is archived (FR-009). */
  write?: boolean;
}

/** Resolves the caller's scope in a workspace, for routes that learn the workspace ID late. */
export async function resolveScope(
  c: Context<AppEnv>,
  workspaceId: string,
  minRole: WorkspaceRole,
  options: Pick<WorkspaceAccessOptions, "write"> = {},
): Promise<WorkspaceScope> {
  const principal = c.var.principal;
  // Feature 011: a plugin's token is pinned to its installation's workspace (research R5).
  if (principal.plugin && principal.plugin.workspaceId !== workspaceId) {
    throw new AppError("NOT_FOUND");
  }
  const found = await getWorkspaceAndMembership(c.env.DB, workspaceId, principal.userId);
  if (!found) throw new AppError("NOT_FOUND");
  if (!principal.isDeploymentAdmin && !found.role) throw new AppError("NOT_FOUND");
  if (options.write && found.workspace.archivedAt !== null)
    throw new AppError("WORKSPACE_ARCHIVED");
  if (principal.isDeploymentAdmin) {
    return { kind: "deployment_admin", workspaceId, actor: principal, role: "admin" };
  }
  const role = found.role as WorkspaceRole;
  if (WORKSPACE_ROLE_RANK[role] < WORKSPACE_ROLE_RANK[minRole]) throw new AppError("FORBIDDEN");
  return { kind: "member", workspaceId, actor: principal, role };
}

export function workspaceAccess(minRole: WorkspaceRole, options: WorkspaceAccessOptions = {}) {
  const param = options.param ?? "id";
  return createMiddleware<AppEnv>(async (c, next) => {
    const workspaceId = c.req.param(param);
    if (!workspaceId) throw new AppError("NOT_FOUND");
    c.set("scope", await resolveScope(c, workspaceId, minRole, options));
    await next();
  });
}
