/**
 * Roles (spec FR-013, research R7, data-model.md `member.role` and `user.role`).
 *
 * Workspace roles are exactly admin, member and viewer. The organization plugin's built-in
 * `owner` role is never defined or assigned. Deployment-level roles are `user` and
 * `deployment_admin`; deployment admins may never delete users (FR-023a) or impersonate.
 */
import { createAccessControl } from "better-auth/plugins/access";

export const WORKSPACE_ROLES = ["admin", "member", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

/** Higher rank = more access. Used for `workspaceAccess(minRole)`. */
export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
};

export const DEPLOYMENT_ROLES = ["user", "deployment_admin"] as const;
export type DeploymentRole = (typeof DEPLOYMENT_ROLES)[number];
export const DEPLOYMENT_ADMIN_ROLE: DeploymentRole = "deployment_admin";

const workspaceStatements = {
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  team: ["create", "update", "delete"],
  ac: ["create", "read", "update", "delete"],
} as const;

export const workspaceAc = createAccessControl(workspaceStatements);

export const workspaceRoles = {
  admin: workspaceAc.newRole({
    organization: ["update"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
  }),
  member: workspaceAc.newRole({}),
  viewer: workspaceAc.newRole({}),
};

const deploymentStatements = {
  user: [
    "create",
    "list",
    "set-role",
    "ban",
    "impersonate",
    "impersonate-admins",
    "delete",
    "set-password",
    "set-email",
    "set-phone",
    "get",
    "update",
  ],
  session: ["list", "revoke", "delete"],
} as const;

export const deploymentAc = createAccessControl(deploymentStatements);

export const deploymentRoles = {
  user: deploymentAc.newRole({ user: [], session: [] }),
  deployment_admin: deploymentAc.newRole({
    user: ["create", "list", "set-role", "ban", "set-password", "get", "update"],
    session: ["list", "revoke"],
  }),
};

export function isWorkspaceRole(value: string): value is WorkspaceRole {
  return (WORKSPACE_ROLES as readonly string[]).includes(value);
}
