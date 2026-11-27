/**
 * Every repository function on workspace-owned data takes a WorkspaceScope (constitution VI,
 * data-model.md "Repository rule"). It is built only by the permission middleware.
 */
import type { WorkspaceRole } from "../permissions/roles";

export interface Actor {
  userId: string;
  name: string;
  email: string;
  isDeploymentAdmin: boolean;
}

export type WorkspaceScope =
  /** An explicit member of the workspace. */
  | { kind: "member"; workspaceId: string; actor: Actor; role: WorkspaceRole }
  /** A deployment admin: Admin rights in every workspace without a member row (FR-016a). */
  | { kind: "deployment_admin"; workspaceId: string; actor: Actor; role: "admin" };

export function scopeRole(scope: WorkspaceScope): WorkspaceRole {
  return scope.role;
}
