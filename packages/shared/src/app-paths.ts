/**
 * Feature 016 (research R10): the web app's page addresses that are written outside its router,
 * by the server (emails, notification links, the account-linking return) and in raw HTML (mention
 * links). Router links in the web app use typed route ids instead.
 */

/** The account page, under Settings → My account. */
export const ACCOUNT_SETTINGS_PATH = "/settings/account";

/** A page under Settings → Workspace (contracts/ui-routes.md). */
export type WorkspaceSettingsPage =
  | "general"
  | "members"
  | "labels"
  | "workflows"
  | "plugins"
  | "audit";

/** A page under Settings → Deployment, for deployment admins. */
export type DeploymentSettingsPage =
  | "workspaces"
  | "workflows"
  | "users"
  | "sign-in"
  | "email"
  | "files"
  | "backups"
  | "domains"
  | "audit";

export function workspaceSettingsPath(workspaceId: string, page: WorkspaceSettingsPage): string {
  return `/settings/workspace/${encodeURIComponent(workspaceId)}/${page}`;
}

export function deploymentSettingsPath(page: DeploymentSettingsPage): string {
  return `/settings/deployment/${page}`;
}
