import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProjectHeader } from "../../../../../../components/projects/ProjectHeader";
import { ReadOnlyNotice } from "../../../../../../components/projects/ReadOnlyNotice";
import { TaskDrawer } from "../../../../../../components/tasks/TaskDrawer";
import { ErrorState, Skeleton } from "../../../../../../components/ui/states";
import { ApiError } from "../../../../../../lib/api";
import { useProjectAccess } from "../../../../../../lib/me";
import { useProjectLive } from "../../../../../../lib/project-live";
import { projectQuery } from "../../../../../../lib/projects";
import { validateTaskSearch } from "../../../../../../lib/task-drawer";

/**
 * A project (feature 003 contracts/ui-contract.md "Routes"): its name is the page's one `h1`, with
 * the Board and List views beneath. Outside the workspace layout (`$id_`), so the workspace name
 * isn't a second `h1`.
 */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key")({
  // `?task=ONB-4` opens that task's drawer over any of the project's views (feature 005 R4).
  validateSearch: validateTaskSearch,
  component: ProjectLayout,
});

export { useProjectAccess };

function ProjectLayout() {
  const { t } = useTranslation();
  const { id, key } = Route.useParams();
  const { task: openTask } = Route.useSearch();
  const navigate = useNavigate();
  const project = useQuery(projectQuery(id, key));
  const { isViewer, workspace } = useProjectAccess(id);
  useProjectLive(id, project.data?.project.id);
  // A `?task=` that can't be seen: the not-found sentence in place of the drawer, and the
  // address without it, so a reload doesn't show it again (research R4).
  const [missingTask, setMissingTask] = useState<string | null>(null);
  const { pathname } = useLocation();
  // The notice goes once the person moves to another view or opens another task. Both checks
  // compare with what's current, since the drawer reports a missing task in the same commit.
  const shownAt = useRef(pathname);
  useEffect(() => {
    if (shownAt.current === pathname) return;
    shownAt.current = pathname;
    setMissingTask(null);
  }, [pathname]);
  useEffect(() => {
    if (openTask) setMissingTask((missing) => (missing === openTask ? missing : null));
  }, [openTask]);
  const onTaskNotFound = useCallback(
    (ref: string) => {
      setMissingTask(ref);
      void navigate({
        to: ".",
        search: (prev: Record<string, unknown>) => {
          const { task: _missing, ...rest } = prev;
          return rest;
        },
        replace: true,
      });
    },
    [navigate],
  );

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

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ProjectHeader workspaceId={id} workspaceName={workspace?.name} project={p}>
        <ReadOnlyNotice archived={p.archivedAt !== null} viewer={isViewer} />
      </ProjectHeader>
      {missingTask !== null ? (
        <p
          role="status"
          className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          {t("common.notFound")}
        </p>
      ) : null}
      <Outlet />
      <TaskDrawer
        workspaceId={id}
        projectKey={p.key}
        taskRef={openTask}
        onNotFound={onTaskNotFound}
      />
    </div>
  );
}
