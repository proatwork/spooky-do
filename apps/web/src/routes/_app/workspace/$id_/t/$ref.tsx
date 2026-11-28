import { parseTaskRef } from "@ppm/shared";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { TaskDetail } from "../../../../../components/tasks/TaskDetail";
import { ErrorState, Skeleton } from "../../../../../components/ui/states";
import { ApiError } from "../../../../../lib/api";
import { useProjectLive } from "../../../../../lib/project-live";
import { projectQuery } from "../../../../../lib/projects";
import { taskQuery } from "../../../../../lib/tasks";
import { useProjectAccess } from "../p/$key/route";

/**
 * A task's own page (feature 003 FR-010): `/workspace/{id}/t/ONB-1`. A link to it survives the
 * sign-in redirect through 001's `next` parameter, like any other signed-in page.
 */
export const Route = createFileRoute("/_app/workspace/$id_/t/$ref")({
  component: TaskPage,
});

function TaskPage() {
  const { t } = useTranslation();
  const { id, ref } = Route.useParams();
  const key = parseTaskRef(ref)?.key ?? "";
  const task = useQuery({ ...taskQuery(id, ref), enabled: key !== "" });
  const project = useQuery({ ...projectQuery(id, key), enabled: key !== "" });
  const { canEdit, isAdmin, isViewer } = useProjectAccess(id);
  useProjectLive(id, project.data?.project.id);

  const notFound =
    key === "" ||
    (task.error instanceof ApiError && task.error.status === 404) ||
    (project.error instanceof ApiError && project.error.status === 404);
  if (notFound) return <ErrorState message={t("common.notFound")} />;
  if ((task.isError && !task.data) || (project.isError && !project.data)) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => {
          void task.refetch();
          void project.refetch();
        }}
        retrying={task.isFetching || project.isFetching}
      />
    );
  }
  if (!task.data || !project.data) return <Skeleton rows={5} />;
  return (
    <div className="flex flex-col gap-4">
      {task.data.projectArchived ? (
        <p
          role="status"
          className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          {t("projects.archivedBanner")}
        </p>
      ) : isViewer ? (
        <p className="text-sm text-muted">{t("board.viewerNote")}</p>
      ) : null}
      <TaskDetail
        workspaceId={id}
        project={project.data.project}
        columns={project.data.columns}
        data={task.data}
        canEdit={canEdit}
        isAdmin={isAdmin}
      />
    </div>
  );
}
