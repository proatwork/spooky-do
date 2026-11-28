import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { NAV_LINK_CLASS } from "../../../../../../components/shell/nav-link";
import { PageHeader } from "../../../../../../components/ui/page-header";
import { ErrorState, Skeleton } from "../../../../../../components/ui/states";
import { ApiError } from "../../../../../../lib/api";
import { useWorkspace } from "../../../../../../lib/me";
import { useProjectLive } from "../../../../../../lib/project-live";
import { projectQuery } from "../../../../../../lib/projects";

/**
 * A project (feature 003 contracts/ui-contract.md "Routes"): its name is the page's one `h1`, with
 * the Board and List views beneath. Outside the workspace layout (`$id_`), so the workspace name
 * isn't a second `h1`.
 */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key")({
  component: ProjectLayout,
});

export function useProjectAccess(workspaceId: string) {
  const { workspace } = useWorkspace(workspaceId);
  const canEdit = Boolean(workspace && workspace.role !== "viewer" && !workspace.archived);
  const isAdmin = Boolean(workspace && workspace.role === "admin" && !workspace.archived);
  return { workspace, canEdit, isAdmin, isViewer: workspace?.role === "viewer" };
}

function ProjectLayout() {
  const { t } = useTranslation();
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  const { isViewer } = useProjectAccess(id);
  useProjectLive(id, project.data?.project.id);

  if (project.error instanceof ApiError && project.error.status === 404) {
    return <ErrorState message={t("common.notFound")} />;
  }
  if (project.isError && !project.data) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => project.refetch()}
        retrying={project.isFetching}
      />
    );
  }
  if (!project.data) return <Skeleton rows={4} />;
  const { project: p } = project.data;
  const view = (to: "board" | "list" | "activity" | "archive" | "settings", label: string) => (
    <Link
      to={`/workspace/$id/p/$key/${to}`}
      params={{ id, key: p.key }}
      className={`${NAV_LINK_CLASS} min-h-8`}
    >
      {label}
    </Link>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader title={p.name} description={p.description}>
        {p.archivedAt !== null ? (
          <p
            role="status"
            className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
          >
            {t("projects.archivedBanner")}
          </p>
        ) : isViewer ? (
          <p className="text-sm text-muted">{t("board.viewerNote")}</p>
        ) : null}
        <div className="flex flex-wrap gap-1">
          {view("board", t("projects.board"))}
          {view("list", t("projects.list"))}
          {view("activity", t("activity.view"))}
          {view("archive", t("projects.archiveView"))}
          {view("settings", t("projects.settings"))}
        </div>
      </PageHeader>
      <Outlet />
    </div>
  );
}
