/**
 * The workspace's part of the main sidebar (feature 016 FR-003, FR-004): Home and My tasks as two
 * plain links, then the "Projects" group with the workspace's live projects by name, the current
 * one marked, and "Add project" for Members and Admins. The group collapses, remembered in this
 * browser. Everything else about the workspace lives under Settings.
 */
import { parseTaskRef } from "@ppm/shared";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MeWorkspace } from "../../lib/me";
import { projectsQuery } from "../../lib/projects";
import { PlusIcon } from "../icons";
import { CreateProjectDialog } from "../projects/CreateProjectDialog";
import { NavGroup, useCollapsedGroups } from "./NavGroup";
import { NAV_LINK_CLASS, NavLink } from "./nav-link";

export function WorkspaceNav({ workspace }: { workspace: MeWorkspace }) {
  const { t } = useTranslation();
  const { collapsed, toggle } = useCollapsedGroups();
  const params = { id: workspace.id };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <ul className="flex flex-col gap-0.5">
        <li>
          <NavLink to="/workspace/$id" params={params} activeOptions={{ exact: true }}>
            {t("workspace.home")}
          </NavLink>
        </li>
        <li>
          <NavLink to="/workspace/$id/my-tasks" params={params}>
            {t("myTasks.title")}
          </NavLink>
        </li>
      </ul>
      <NavGroup
        title={t("sidebar.projects")}
        collapsed={collapsed.projects}
        onToggle={() => toggle("projects")}
        grow
      >
        <ProjectLinks workspace={workspace} />
      </NavGroup>
    </div>
  );
}

/** The open project: from a project view's `$key`, or the full page's task number (research R8). */
function useCurrentProjectKey(): string | undefined {
  const params = useParams({ strict: false }) as { key?: string; ref?: string };
  if (params.key) return params.key.toUpperCase();
  return params.ref ? parseTaskRef(params.ref)?.key : undefined;
}

function ProjectLinks({ workspace }: { workspace: MeWorkspace }) {
  const { t } = useTranslation();
  const { data: projects } = useQuery(projectsQuery(workspace.id));
  const current = useCurrentProjectKey();
  const [creating, setCreating] = useState(false);
  const canCreate = workspace.role !== "viewer" && !workspace.archived;
  return (
    <>
      <ul aria-label={t("sidebar.projects")} className="flex flex-col gap-0.5">
        {(projects ?? []).map((p) => (
          <li key={p.id}>
            <NavLink
              to="/workspace/$id/p/$key"
              params={{ id: workspace.id, key: p.key }}
              // Marked by hand: the task's full page sits outside the project's own routes.
              activeOptions={{ exact: true }}
              aria-current={p.key === current ? "page" : undefined}
              title={p.name}
            >
              {p.name}
            </NavLink>
          </li>
        ))}
      </ul>
      {canCreate ? (
        <>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className={`${NAV_LINK_CLASS} mt-0.5 w-full`}
          >
            <PlusIcon size={14} className="shrink-0" />
            {t("sidebar.addProject")}
          </button>
          <CreateProjectDialog
            workspaceId={workspace.id}
            open={creating}
            onOpenChange={setCreating}
          />
        </>
      ) : null}
    </>
  );
}
