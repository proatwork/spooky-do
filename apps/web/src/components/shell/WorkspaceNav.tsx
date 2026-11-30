/**
 * The workspace's part of the sidebar, as Kaneo's (feature 005 FR-017, research R8): an "Overview"
 * group with Home, Members, Labels and Workflows (feature 009) for everyone, Settings and Audit
 * log for its admins (deployment admins count as admins everywhere, 002 FR-016a), and a
 * "Projects" group with the workspace's live projects by name, the current one marked, and "Add
 * project" for Members and Admins. Each group collapses, remembered in this browser.
 */
import { parseTaskRef } from "@ppm/shared";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MeWorkspace } from "../../lib/me";
import { projectsQuery } from "../../lib/projects";
import { ChevronIcon, PlusIcon } from "../icons";
import { CreateProjectDialog } from "../projects/CreateProjectDialog";
import { NAV_LINK_CLASS, NavLink } from "./nav-link";

/** data-model.md "Browser state": which groups are collapsed, for every workspace. */
export const SIDEBAR_GROUPS_KEY = "ppm.sidebar.groups";

type Group = "overview" | "projects";
type Collapsed = Record<Group, boolean>;

function rememberedGroups(): Collapsed {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) ?? "{}") as Partial<Collapsed>;
    return { overview: raw.overview === true, projects: raw.projects === true };
  } catch {
    return { overview: false, projects: false };
  }
}

function rememberGroups(collapsed: Collapsed) {
  try {
    localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(collapsed));
  } catch {
    // Not remembering is harmless: both groups start open next time.
  }
}

export function WorkspaceNav({ workspace }: { workspace: MeWorkspace }) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(rememberedGroups);
  const toggle = (group: Group) =>
    setCollapsed((old) => {
      const next = { ...old, [group]: !old[group] };
      rememberGroups(next);
      return next;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <NavGroup
        title={t("sidebar.overview")}
        collapsed={collapsed.overview}
        onToggle={() => toggle("overview")}
      >
        <WorkspacePages workspace={workspace} />
      </NavGroup>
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

function NavGroup({
  title,
  collapsed,
  onToggle,
  grow = false,
  children,
}: {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  /** The projects list takes the room that's left and scrolls on its own. */
  grow?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const bodyId = useId();
  return (
    <div className={`flex flex-col gap-1 ${grow ? "min-h-0 flex-1" : ""}`}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        aria-label={t(collapsed ? "sidebar.expand" : "sidebar.collapse", { group: title })}
        onClick={onToggle}
        className="flex min-h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-muted hover:bg-hover hover:text-ink"
      >
        <span className="flex-1 text-left">{title}</span>
        <ChevronIcon size={14} className={collapsed ? "-rotate-90" : ""} />
      </button>
      <div id={bodyId} hidden={collapsed} className={grow ? "min-h-0 flex-1 overflow-y-auto" : ""}>
        {children}
      </div>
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

function WorkspacePages({ workspace }: { workspace: MeWorkspace }) {
  const { t } = useTranslation();
  const params = { id: workspace.id };
  return (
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
      <li>
        <NavLink to="/workspace/$id/members" params={params}>
          {t("workspace.members")}
        </NavLink>
      </li>
      <li>
        <NavLink to="/workspace/$id/labels" params={params}>
          {t("workspace.labels")}
        </NavLink>
      </li>
      <li>
        <NavLink to="/workspace/$id/workflows" params={params}>
          {t("workspace.workflows")}
        </NavLink>
      </li>
      <li>
        <NavLink to="/workspace/$id/plugins" params={params}>
          {t("workspace.plugins")}
        </NavLink>
      </li>
      {workspace.role === "admin" ? (
        <>
          <li>
            <NavLink to="/workspace/$id/settings" params={params}>
              {t("workspace.settings")}
            </NavLink>
          </li>
          <li>
            <NavLink to="/workspace/$id/audit" params={params}>
              {t("workspace.audit")}
            </NavLink>
          </li>
        </>
      ) : null}
    </ul>
  );
}
