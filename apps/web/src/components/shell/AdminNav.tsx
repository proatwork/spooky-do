/**
 * The admin view of the sidebar (feature 002 FR-004, clarification 2026-11-27): "Back to
 * {workspace}" first, then only the admin pages. The workspace is the one last used, which the
 * session already carries and the switcher keeps current.
 */

import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { MeWorkspace } from "../../lib/me";
import { BackIcon } from "../icons";
import { NAV_LINK_CLASS, NavLink } from "./nav-link";

export function AdminNav({ backTo }: { backTo: MeWorkspace | undefined }) {
  const { t } = useTranslation();
  const back = backTo ? t("shell.backTo", { workspace: backTo.name }) : t("shell.backToWorkspaces");
  return (
    <div className="flex flex-col gap-0.5">
      <Link
        {...(backTo ? { to: "/workspace/$id", params: { id: backTo.id } } : { to: "/" })}
        activeOptions={{ exact: true }}
        className={`${NAV_LINK_CLASS} mb-2 text-muted`}
      >
        <BackIcon className="shrink-0" />
        <span className="min-w-0 truncate" title={back}>
          {back}
        </span>
      </Link>
      <NavLink to="/admin/workspaces">{t("admin.navWorkspaces")}</NavLink>
      <NavLink to="/admin/workflows">{t("admin.navWorkflows")}</NavLink>
      <NavLink to="/admin/users">{t("admin.navUsers")}</NavLink>
      <NavLink to="/admin/sign-in">{t("admin.navSignIn")}</NavLink>
      <NavLink to="/admin/email">{t("admin.navEmail")}</NavLink>
      <NavLink to="/admin/files">{t("admin.navFiles")}</NavLink>
      <NavLink to="/admin/backups">{t("admin.navBackups")}</NavLink>
      <NavLink to="/admin/domains">{t("admin.navDomains")}</NavLink>
      <NavLink to="/admin/audit">{t("admin.navAudit")}</NavLink>
    </div>
  );
}
