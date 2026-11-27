/**
 * The workspace's pages in the sidebar (feature 002 FR-003): Home and Members for everyone,
 * Settings and Audit log for its admins (deployment admins count as admins everywhere, FR-016a).
 */
import { useTranslation } from "react-i18next";
import type { MeWorkspace } from "../../lib/me";
import { NavLink } from "./nav-link";

export function WorkspaceNav({ workspace }: { workspace: MeWorkspace }) {
  const { t } = useTranslation();
  const params = { id: workspace.id };
  return (
    <div className="flex flex-col gap-0.5">
      <NavLink to="/workspace/$id" params={params} activeOptions={{ exact: true }}>
        {t("workspace.home")}
      </NavLink>
      <NavLink to="/workspace/$id/members" params={params}>
        {t("workspace.members")}
      </NavLink>
      {workspace.role === "admin" ? (
        <>
          <NavLink to="/workspace/$id/settings" params={params}>
            {t("workspace.settings")}
          </NavLink>
          <NavLink to="/workspace/$id/audit" params={params}>
            {t("workspace.audit")}
          </NavLink>
        </>
      ) : null}
    </div>
  );
}
