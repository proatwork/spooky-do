import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ReadOnlyNotice } from "../../../../../components/projects/ReadOnlyNotice";
import { TaskActions } from "../../../../../components/tasks/TaskActions";
import { TaskDetail } from "../../../../../components/tasks/TaskDetail";
import { TaskProperties } from "../../../../../components/tasks/TaskProperties";
import { ErrorState, Skeleton } from "../../../../../components/ui/states";
import { useProjectLive } from "../../../../../lib/project-live";
import { useTaskSurface } from "../../../../../lib/task-surface";

/**
 * A task's full page (feature 003 FR-010, feature 005 research R14): `/workspace/{id}/t/ONB-1`,
 * laid out like Kaneo's, with the breadcrumb "{project} / {KEY-n}" and the header actions on top,
 * the task in a main column and its properties in a panel on the right (above the description on
 * phones). Every task link opens it, and a link survives the sign-in redirect through 001's `next`
 * parameter, like any other signed-in page.
 */
export const Route = createFileRoute("/_app/workspace/$id_/t/$ref")({
  component: TaskPage,
});

function TaskPage() {
  const { t } = useTranslation();
  const { id, ref } = Route.useParams();
  const navigate = useNavigate();
  const surface = useTaskSurface(id, ref);
  const { task, project, canEdit, isAdmin, isViewer } = surface;
  useProjectLive(id, project.data?.project.id);

  if (surface.notFound) return <ErrorState message={t("common.notFound")} />;
  if (surface.failed) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={surface.retry}
        retrying={surface.retrying}
      />
    );
  }
  if (!task.data || !project.data || surface.placeholder) return <Skeleton rows={5} />;
  const data = task.data;
  const { project: p, columns } = project.data;
  const editable = canEdit && !data.projectArchived && data.task.archivedAt === null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <nav aria-label={t("taskPage.breadcrumb")} className="min-w-0 text-sm">
          <ol className="flex flex-wrap items-center gap-1.5 text-muted">
            <li>
              <Link
                to="/workspace/$id/p/$key/board"
                params={{ id, key: p.key }}
                className="text-ink no-underline hover:underline"
              >
                {p.name}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="font-mono">
              {data.task.ref}
            </li>
          </ol>
        </nav>
        {editable ? (
          <div className="ml-auto flex items-center gap-1">
            <TaskActions
              workspaceId={id}
              projectKey={p.key}
              task={data.task}
              onArchived={() =>
                navigate({ to: "/workspace/$id/p/$key", params: { id, key: p.key } })
              }
            />
          </div>
        ) : null}
      </div>
      <ReadOnlyNotice archived={data.projectArchived} viewer={isViewer} />
      <TaskDetail
        // A fresh body per task: an open editor never carries over to the next task's page.
        key={data.task.ref}
        workspaceId={id}
        project={p}
        columns={columns}
        data={data}
        canEdit={canEdit}
        isAdmin={isAdmin}
        headingLevel={1}
        layout="page"
        properties={
          <PropertiesPanel>
            <TaskProperties
              workspaceId={id}
              projectKey={p.key}
              columns={columns}
              task={data.task}
              editable={editable}
              layout="panel"
            />
          </PropertiesPanel>
        }
      />
    </div>
  );
}

function PropertiesPanel({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby="task-properties"
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface-raised p-4"
    >
      <h2 id="task-properties" className="text-sm font-semibold text-ink">
        {t("taskPage.properties")}
      </h2>
      {children}
    </section>
  );
}
