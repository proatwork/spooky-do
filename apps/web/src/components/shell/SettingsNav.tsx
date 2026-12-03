/**
 * The Settings menu (feature 016 FR-009–FR-011, US2, US4): it replaces the main menu on every
 * `/settings` page. "Back to {workspace}" first, then one collapsible heading per area: My account,
 * the workspace's pages for the person's role, and Deployment for deployment admins only.
 */
import type { DeploymentSettingsPage, WorkspaceSettingsPage } from "@ppm/shared";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { MeWorkspace } from "../../lib/me";
import { DEPLOYMENT_PAGES, workspaceSettingsPages } from "../../lib/settings-nav";
import { BackIcon } from "../icons";
import { NavGroup, useCollapsedGroups } from "./NavGroup";
import { NAV_LINK_CLASS, NavLink } from "./nav-link";

export function SettingsNav({
  workspace,
  isDeploymentAdmin,
}: {
  /** The workspace the menu is about (FR-012); none when the person is in no workspace. */
  workspace: MeWorkspace | undefined;
  isDeploymentAdmin: boolean;
}) {
  const { t } = useTranslation();
  const { collapsed, toggle } = useCollapsedGroups();
  // Literal keys, so the catalog check sees every one in use.
  const workspacePageLabel: Record<WorkspaceSettingsPage, string> = {
    general: t("workspace.general"),
    members: t("workspace.members"),
    labels: t("workspace.labels"),
    workflows: t("workspace.workflows"),
    plugins: t("workspace.plugins"),
    audit: t("workspace.audit"),
  };
  const deploymentPageLabel: Record<DeploymentSettingsPage, string> = {
    workspaces: t("admin.navWorkspaces"),
    workflows: t("admin.navWorkflows"),
    users: t("admin.navUsers"),
    "sign-in": t("admin.navSignIn"),
    email: t("admin.navEmail"),
    files: t("admin.navFiles"),
    backups: t("admin.navBackups"),
    domains: t("admin.navDomains"),
    audit: t("admin.navAudit"),
  };
  const back = workspace
    ? t("shell.backTo", { workspace: workspace.name })
    : t("shell.backToWorkspaces");
  const workspaceHeading = workspace
    ? t("settings.workspaceHeading", { workspace: workspace.name })
    : "";

  return (
    <div className="flex flex-col gap-4">
      <Link
        {...(workspace ? { to: "/workspace/$id", params: { id: workspace.id } } : { to: "/" })}
        activeOptions={{ exact: true }}
        className={`${NAV_LINK_CLASS} text-muted`}
      >
        <BackIcon className="shrink-0" />
        <span className="min-w-0 truncate" title={back}>
          {back}
        </span>
      </Link>

      <NavGroup
        title={t("settings.myAccount")}
        collapsed={collapsed.account}
        onToggle={() => toggle("account")}
      >
        <ul className="flex flex-col gap-0.5">
          <li>
            <NavLink to="/settings/account">{t("settings.account")}</NavLink>
          </li>
        </ul>
      </NavGroup>

      {workspace ? (
        <NavGroup
          title={workspaceHeading}
          collapsed={collapsed.workspace}
          onToggle={() => toggle("workspace")}
        >
          <ul className="flex flex-col gap-0.5">
            {workspaceSettingsPages(workspace.role).map((page) => (
              <li key={page}>
                <NavLink to={`/settings/workspace/$id/${page}`} params={{ id: workspace.id }}>
                  {workspacePageLabel[page]}
                </NavLink>
              </li>
            ))}
          </ul>
        </NavGroup>
      ) : null}

      {isDeploymentAdmin ? (
        <NavGroup
          title={t("settings.deployment")}
          collapsed={collapsed.deployment}
          onToggle={() => toggle("deployment")}
        >
          <ul className="flex flex-col gap-0.5">
            {DEPLOYMENT_PAGES.map((page) => (
              <li key={page}>
                <NavLink to={`/settings/deployment/${page}`}>{deploymentPageLabel[page]}</NavLink>
              </li>
            ))}
          </ul>
        </NavGroup>
      ) : null}
    </div>
  );
}
