/**
 * A project's header, as Kaneo's (feature 005 FR-018; contracts/ui-contract.md "Project header"):
 * the breadcrumb "{workspace} / {project}", the project's name as the page's `h1`, and compact
 * tabs for its views, each with an icon and its name, the current one marked. A public project
 * shows a "Public" badge beside its name (feature 014).
 */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Project } from "../../lib/projects";
import { ActivityIcon, ArchiveIcon, BoardIcon, ListIcon, SettingsIcon } from "../icons";

type View = "board" | "list" | "activity" | "archive" | "settings";

const TAB_CLASS =
  "inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted no-underline transition-colors duration-150 hover:bg-hover hover:text-ink aria-[current=page]:bg-hover aria-[current=page]:font-semibold aria-[current=page]:text-ink";

export function ProjectHeader({
  workspaceId,
  workspaceName,
  project,
  children,
}: {
  workspaceId: string;
  workspaceName: string | undefined;
  project: Project;
  /** Notices under the title, such as the archived banner. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const views: [View, string, ReactNode][] = [
    ["board", t("projects.board"), <BoardIcon key="board" />],
    ["list", t("projects.list"), <ListIcon key="list" />],
    ["activity", t("activity.view"), <ActivityIcon key="activity" />],
    ["archive", t("projects.archiveView"), <ArchiveIcon key="archive" />],
    ["settings", t("projects.settings"), <SettingsIcon key="settings" />],
  ];
  return (
    <header className="flex flex-col gap-3">
      <nav aria-label={t("taskPage.breadcrumb")} className="text-sm">
        <ol className="flex flex-wrap items-center gap-1.5 text-muted">
          <li>
            <Link
              to="/workspace/$id"
              params={{ id: workspaceId }}
              className="text-muted no-underline hover:text-ink hover:underline"
            >
              {workspaceName}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-ink">
            {project.name}
          </li>
        </ol>
      </nav>
      <div className="flex flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold break-words text-ink">{project.name}</h1>
          {project.publicLink ? (
            // Feature 014 FR-009: members can tell what they write here is visible outside.
            <span
              title={t("publicLink.badgeHint")}
              className="inline-flex min-h-6 items-center rounded-md border border-line bg-surface-sunken px-2 text-xs font-medium text-ink"
            >
              {t("publicLink.badge")}
              <span className="sr-only">: {t("publicLink.badgeHint")}</span>
            </span>
          ) : null}
        </div>
        {project.description ? (
          <p className="max-w-[70ch] text-sm text-muted">{project.description}</p>
        ) : null}
      </div>
      {children}
      <nav aria-label={t("projects.views")} className="-mx-1 overflow-x-auto">
        <ul className="flex gap-1 px-1">
          {views.map(([view, label, icon]) => (
            <li key={view}>
              <Link
                to={`/workspace/$id/p/$key/${view}`}
                params={{ id: workspaceId, key: project.key }}
                // The board and the list share the filter (feature 010 US2 scenario 2).
                search={(prev: Record<string, unknown>) =>
                  (view === "board" || view === "list") && typeof prev.q === "string"
                    ? { q: prev.q }
                    : {}
                }
                className={TAB_CLASS}
              >
                {icon}
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
