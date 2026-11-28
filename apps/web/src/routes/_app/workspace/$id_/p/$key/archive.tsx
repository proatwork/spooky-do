import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../../../components/ui/button";
import { ErrorText } from "../../../../../../components/ui/field";
import { EmptyState, ErrorState, Skeleton } from "../../../../../../components/ui/states";
import { ApiError } from "../../../../../../lib/api";
import { formatDateTime } from "../../../../../../lib/format";
import { forgetArchivedBy } from "../../../../../../lib/project-live";
import { projectKeys, projectQuery } from "../../../../../../lib/projects";
import { archiveQuery, restoreTask, taskKeys } from "../../../../../../lib/tasks";
import { useProjectAccess } from "./route";

/** A project's archive (feature 003 FR-026): what was archived, by whom and when; restore it. */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/archive")({
  component: ArchivePage,
});

function ArchivePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  const archive = useInfiniteQuery(archiveQuery(id, key));
  const { canEdit } = useProjectAccess(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const editable = canEdit && project.data?.project.archivedAt === null;
  const items = archive.data?.pages.flatMap((p) => p.items) ?? [];

  async function restore(ref: string) {
    setBusy(ref);
    setErrors((e) => ({ ...e, [ref]: "" }));
    try {
      await restoreTask(id, ref);
      forgetArchivedBy(id, ref);
      await queryClient.invalidateQueries({ queryKey: taskKeys.project(id, key) });
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(id) });
    } catch (e) {
      setErrors((old) => ({
        ...old,
        [ref]: e instanceof ApiError ? e.message : t("tasks.saveFailed"),
      }));
    } finally {
      setBusy(null);
    }
  }

  if (archive.isError && !archive.data) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => archive.refetch()}
        retrying={archive.isFetching}
      />
    );
  }
  if (!archive.data) return <Skeleton rows={3} />;
  if (items.length === 0) return <EmptyState>{t("projects.archiveEmpty")}</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface-raised">
        {items.map(({ task, archivedByName, archivedSubtaskCount }) => (
          <li
            key={task.id}
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm text-ink">
                <span className="mr-1.5 font-mono text-xs text-muted">{task.ref}</span>{" "}
                <span className="break-words">{task.title}</span>
              </span>
              <span className="text-xs text-muted">
                {t("projects.archivedBy", {
                  person: archivedByName ?? "",
                  date: task.archivedAt ? formatDateTime(task.archivedAt) : "",
                })}
                {archivedSubtaskCount > 0
                  ? ` · ${t("projects.archivedSubtasks", { count: archivedSubtaskCount })}`
                  : ""}
              </span>
              {errors[task.ref] ? <ErrorText>{errors[task.ref]}</ErrorText> : null}
            </div>
            {editable ? (
              <Button
                variant="secondary"
                size="sm"
                pending={busy === task.ref}
                onClick={() => restore(task.ref)}
              >
                {t("tasks.restore")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {archive.hasNextPage ? (
        <Button
          variant="ghost"
          size="sm"
          pending={archive.isFetchingNextPage}
          onClick={() => archive.fetchNextPage()}
        >
          {t("board.loadMore")}
        </Button>
      ) : null}
    </div>
  );
}
