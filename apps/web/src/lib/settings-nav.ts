/**
 * Feature 016 research R3, R4: the Settings area's navigation model, with no React in it. The
 * sidebar, the Settings menu, the workspace switcher and the index routes all ask it which pages
 * a role sees and where a workspace switch goes (contracts/ui-routes.md).
 */
import {
  type DeploymentSettingsPage,
  type WorkspaceRole,
  type WorkspaceSettingsPage,
  workspaceSettingsPath,
} from "@ppm/shared";

export const SETTINGS_PREFIX = "/settings";
const WORKSPACE_SETTINGS_PREFIX = `${SETTINGS_PREFIX}/workspace/`;

/** Every page under the Workspace heading, in menu order (data-model.md "Navigation model"). */
const WORKSPACE_PAGES: readonly WorkspaceSettingsPage[] = [
  "general",
  "members",
  "labels",
  "workflows",
  "plugins",
  "audit",
];

/** Pages only the workspace's Admins see (spec FR-010). */
const ADMIN_ONLY_PAGES: ReadonlySet<WorkspaceSettingsPage> = new Set(["general", "audit"]);

/** The pages under the Deployment heading, in menu order. */
export const DEPLOYMENT_PAGES: readonly DeploymentSettingsPage[] = [
  "workspaces",
  "workflows",
  "users",
  "sign-in",
  "email",
  "files",
  "backups",
  "domains",
  "audit",
];

export function workspaceSettingsPages(role: WorkspaceRole): WorkspaceSettingsPage[] {
  return WORKSPACE_PAGES.filter((page) => role === "admin" || !ADMIN_ONLY_PAGES.has(page));
}

export function firstWorkspaceSettingsPage(role: WorkspaceRole): WorkspaceSettingsPage {
  return workspaceSettingsPages(role)[0] as WorkspaceSettingsPage;
}

export function isSettingsPath(pathname: string): boolean {
  return pathname === SETTINGS_PREFIX || pathname.startsWith(`${SETTINGS_PREFIX}/`);
}

function isWorkspaceSettingsPage(value: string | undefined): value is WorkspaceSettingsPage {
  return WORKSPACE_PAGES.includes(value as WorkspaceSettingsPage);
}

/**
 * Where picking `workspace` in the switcher goes from `pathname` (spec FR-013):
 * - a Workspace settings page: the same page if the new role may use it, else its first page;
 *   a workflow's own page goes to the Workflows list, since the template is the old workspace's;
 * - the account page and Deployment pages: they stay, and the menu follows the new workspace;
 * - anywhere else: the new workspace's Home, as before this feature.
 */
export function switchTarget(
  pathname: string,
  workspace: { id: string; role: WorkspaceRole },
): string {
  if (pathname.startsWith(WORKSPACE_SETTINGS_PREFIX)) {
    // `/settings/workspace/{id}/{page}/…`: the page is the segment after the id.
    const page = pathname.slice(WORKSPACE_SETTINGS_PREFIX.length).split("/")[1];
    const target =
      isWorkspaceSettingsPage(page) && workspaceSettingsPages(workspace.role).includes(page)
        ? page
        : firstWorkspaceSettingsPage(workspace.role);
    return workspaceSettingsPath(workspace.id, target);
  }
  if (isSettingsPath(pathname)) return pathname;
  return `/workspace/${encodeURIComponent(workspace.id)}`;
}
