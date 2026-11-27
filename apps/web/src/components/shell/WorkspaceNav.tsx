/**
 * The workspace's pages in the sidebar (feature 002 FR-003): Home and Members for everyone,
 * Settings and Audit log for its admins (deployment admins count as admins everywhere, FR-016a).
 */
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { MeWorkspace } from "../../lib/me";
import { projectsQuery } from "../../lib/projects";
import { NavLink } from "./nav-link";

export function WorkspaceNav({ workspace }: { workspace: MeWorkspace }) {
  return (
    <div className="flex flex-col gap-4">
      <WorkspacePages workspace={workspace} />
      <ProjectLinks workspaceId={workspace.id} />
    </div>
  );
}

/** The workspace's active projects (feature 003 FR-006), the open one marked as current. */
function ProjectLinks({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation();
  const { data: projects } = useQuery(projectsQuery(workspaceId));
  if (!projects || projects.length === 0) return null;
  const headingId = `projects-${workspaceId}`;
  return (
    <div className="flex flex-col gap-0.5">
      <h2 id={headingId} className="px-2.5 pb-1 text-xs font-semibold text-muted">
        {t("projects.title")}
      </h2>
      <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
        {projects.map((p) => (
          <li key={p.id}>
            <NavLink
              to="/workspace/$id/p/$key"
              params={{ id: workspaceId, key: p.key }}
              title={p.name}
            >
              {p.name}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

function WorkspacePages({ workspace }: { workspace: MeWorkspace }) {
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
