/**
 * A task's subtasks in its detail view (feature 003 FR-013, FR-018): each a link with its status
 * and progress, and a field to add another at any level (up to 5).
 */
import { MAX_DEPTH } from "@ppm/shared";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import type { Column } from "../../lib/projects";
import { childrenQuery, columnItems, createTask, type Task, taskKeys } from "../../lib/tasks";
import { Button } from "../ui/button";
import { CONTROL_CLASS, ErrorText } from "../ui/field";
import { SectionHeading } from "../ui/page-header";
import { Progress } from "../ui/progress";
import { ErrorState, Skeleton } from "../ui/states";

export function Subtasks({
  workspaceId,
  projectKey,
  task,
  columns,
  editable,
}: {
  workspaceId: string;
  projectKey: string;
  task: Task;
  columns: Column[];
  editable: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const children = useInfiniteQuery(childrenQuery(workspaceId, projectKey, task.ref));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = columnItems(children.data);
  const columnName = (id: string) => columns.find((c) => c.id === id)?.name ?? "";

  async function add(e: FormEvent) {
    e.preventDefault();
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createTask(workspaceId, projectKey, { title: value, parent: task.ref });
      setTitle("");
      // The new subtask, its parent's progress and the board all change.
      await queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, projectKey) });
      await queryClient.invalidateQueries({ queryKey: taskKeys.one(workspaceId, task.ref) });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("tasks.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading>{t("tasks.subtasks")}</SectionHeading>
      <Progress done={task.progress.done} total={task.progress.total} />
      {children.isError && !children.data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => children.refetch()}
          retrying={children.isFetching}
        />
      ) : !children.data ? (
        <Skeleton rows={2} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">{t("tasks.noSubtasks")}</p>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line bg-surface-raised">
          {items.map((child) => (
            <li
              key={child.id}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
            >
              <Link
                to="/workspace/$id/t/$ref"
                params={{ id: workspaceId, ref: child.ref }}
                className="min-w-0 flex-1 text-sm text-ink no-underline hover:underline"
              >
                <span className="mr-1.5 font-mono text-xs text-muted">{child.ref}</span>{" "}
                <span className="break-words">{child.title}</span>
              </Link>
              <span className="text-xs text-muted">{columnName(child.columnId)}</span>
              <Progress done={child.progress.done} total={child.progress.total} />
            </li>
          ))}
        </ul>
      )}
      {children.hasNextPage ? (
        <Button
          variant="ghost"
          size="sm"
          pending={children.isFetchingNextPage}
          onClick={() => children.fetchNextPage()}
        >
          {t("board.loadMore")}
        </Button>
      ) : null}
      {editable && task.depth < MAX_DEPTH ? (
        <form onSubmit={add} className="flex flex-col gap-1">
          <label htmlFor={`subtask-${task.id}`} className="sr-only">
            {t("tasks.addSubtaskLabel", { task: task.ref })}
          </label>
          <input
            id={`subtask-${task.id}`}
            value={title}
            maxLength={300}
            placeholder={t("tasks.addSubtask")}
            aria-busy={busy || undefined}
            onChange={(e) => setTitle(e.target.value)}
            className={`${CONTROL_CLASS} border-dashed`}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
        </form>
      ) : null}
    </section>
  );
}
