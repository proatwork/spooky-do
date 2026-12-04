import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ReadOnlyNotice } from "../../../../../components/projects/ReadOnlyNotice";
import { FollowButton } from "../../../../../components/tasks/FollowButton";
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
/** Feature 006 research R7: a notification links here with the change to show. */
interface TaskPageSearch {
  highlight?: string;
  through?: number;
}

export function validateTaskPageSearch(search: Record<string, unknown>): TaskPageSearch {
  const highlight = typeof search.highlight === "string" ? search.highlight : undefined;
  const through = Number(search.through);
  return {
    ...(highlight ? { highlight } : {}),
    ...(Number.isInteger(through) && through > 0 ? { through } : {}),
  };
}

export const Route = createFileRoute("/_app/workspace/$id_/t/$ref")({
  validateSearch: validateTaskPageSearch,
  component: TaskPage,
});

/** Feature 017 FR-005a: the full task page keeps the old main-column width, start-aligned. */
const PAGE_WIDTH = "w-full max-w-[72rem]";

function TaskPage() {
  const { t } = useTranslation();
  const { id, ref } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  // Shown once. The address keeps `through`, and the timeline keeps using it, so the list that
  // loaded doesn't change when the highlight goes.
  const dropHighlight = useCallback(() => {
    void navigate({
      to: "/workspace/$id/t/$ref",
      params: { id, ref },
      search: (old: TaskPageSearch) => ({ ...(old.through ? { through: old.through } : {}) }),
      replace: true,
    });
  }, [navigate, id, ref]);
  const surface = useTaskSurface(id, ref);
  const { task, project, canEdit, isAdmin, isViewer } = surface;
  useProjectLive(id, project.data?.project.id);

  if (surface.notFound) {
    return (
      <div className={PAGE_WIDTH}>
        <ErrorState message={t("common.notFound")} />
      </div>
    );
  }
  if (surface.failed) {
    return (
      <div className={PAGE_WIDTH}>
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={surface.retry}
          retrying={surface.retrying}
        />
      </div>
    );
  }
  if (!task.data || !project.data || surface.placeholder) {
    return (
      <div className={PAGE_WIDTH}>
        <Skeleton rows={5} />
      </div>
    );
  }
  const data = task.data;
  const { project: p, columns } = project.data;
  const editable = canEdit && !data.projectArchived && data.task.archivedAt === null;

  return (
    <div className={`${PAGE_WIDTH} flex flex-col gap-5`}>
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
        <div className="ml-auto flex items-center gap-1">
          <FollowButton workspaceId={id} taskRef={data.task.ref} following={data.following} />
          <TaskActions
            workspaceId={id}
            projectKey={p.key}
            task={data.task}
            columns={columns}
            editable={editable}
            onArchived={() => navigate({ to: "/workspace/$id/p/$key", params: { id, key: p.key } })}
          />
        </div>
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
        {...(search.highlight
          ? { highlight: { eventId: search.highlight }, onHighlightShown: dropHighlight }
          : {})}
        {...(search.through ? { through: search.through } : {})}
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
