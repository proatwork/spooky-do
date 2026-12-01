/**
 * The public view of a shared project (feature 014 User Story 3, research R8): read-only, outside
 * the signed-in shell, and calling only `/api/share/*`. It shows what the allowlist returns:
 * statuses with their top-level tasks, and a task with its description and subtasks. It never
 * shows people, comments or activity.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  type PublicColumn,
  type PublicTask,
  type PublicTaskDetail,
  publicColumnPage,
  shareKeys,
} from "../../lib/share";
import { LabelChip } from "../labels/LabelChips";
import { Button } from "../ui/button";
import { MarkdownView } from "../ui/inline-markdown";
import { PriorityBadge } from "../ui/priority";
import { Progress } from "../ui/progress";
import { EmptyState, ErrorState, Skeleton } from "../ui/states";

/** The page frame: the product's name on top, the read-only note at the bottom. */
export function PublicLayout({ appName, children }: { appName?: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="border-b border-line px-4 py-3 md:px-8">
        <p className="text-base font-semibold tracking-tight text-ink">
          {appName ?? t("app.name")}
        </p>
      </header>
      <main id="content" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 p-4 md:p-8">
        {children}
      </main>
      <footer className="px-4 py-6 text-center text-xs text-muted md:px-8">
        {t("share.footer", { appName: appName ?? t("app.name") })}
      </footer>
    </div>
  );
}

/** A link that no longer works, whatever the reason (spec FR-012): one neutral sentence. */
export function DeadLink() {
  const { t } = useTranslation();
  return <EmptyState>{t("share.dead")}</EmptyState>;
}

/** A failed read: a dead link says so; anything else (rate limit, network) can be retried. */
export function PublicError({
  error,
  onRetry,
  retrying,
}: {
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
}) {
  const { t } = useTranslation();
  if (error instanceof ApiError && error.status === 404) {
    return error.details.reason === "task" ? (
      <EmptyState>{t("share.taskNotFound")}</EmptyState>
    ) : (
      <DeadLink />
    );
  }
  return (
    <ErrorState
      message={error instanceof ApiError ? error.message : t("common.unexpectedError")}
      onRetry={onRetry}
      retrying={retrying}
    />
  );
}

function PublicLabels({ labels }: { labels: PublicTask["labels"] }) {
  const { t } = useTranslation();
  if (labels.length === 0) return null;
  return (
    <ul aria-label={t("labels.listLabel")} className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <li key={label.name}>
          <LabelChip label={{ id: label.name, ...label }} />
        </li>
      ))}
    </ul>
  );
}

function TaskMeta({ task }: { task: PublicTask }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <PriorityBadge priority={task.priority} compact />
      {task.dueDate ? <span className="text-xs text-muted">{task.dueDate}</span> : null}
      <Progress done={task.progress.done} total={task.progress.total} />
      <PublicLabels labels={task.labels} />
    </div>
  );
}

/** One task in a list: its number, title (a link to its public page) and properties. */
export function PublicTaskRow({ token, task }: { token: string; task: PublicTask }) {
  return (
    <li className="flex flex-col gap-1 border-b border-line py-2.5 last:border-b-0">
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 font-mono text-xs text-muted">{task.ref}</span>
        <Link
          to="/share/$token/t/$ref"
          params={{ token, ref: task.ref }}
          className="min-w-0 text-sm font-medium break-words text-ink hover:underline"
        >
          {task.title}
        </Link>
      </div>
      <TaskMeta task={task} />
    </li>
  );
}

/** One status with its top-level tasks, 50 at a time (spec FR-016). */
export function PublicStatusGroup({ token, column }: { token: string; column: PublicColumn }) {
  const { t } = useTranslation();
  const pages = useInfiniteQuery({
    queryKey: [...shareKeys.all(token), "column", column.id],
    queryFn: ({ pageParam }) => publicColumnPage(token, column.id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: column.taskCount > 0,
    retry: false,
  });
  const tasks = pages.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section aria-labelledby={`status-${column.id}`} className="flex flex-col gap-2">
      <h2 id={`status-${column.id}`} className="flex items-baseline gap-2 text-base font-semibold">
        <span className="text-ink">{column.name}</span>
        <span className="text-sm font-normal text-muted">{column.taskCount}</span>
      </h2>
      {pages.isPending && column.taskCount > 0 ? (
        <Skeleton rows={Math.min(column.taskCount, 3)} />
      ) : pages.isError && !pages.data ? (
        <PublicError
          error={pages.error}
          onRetry={() => pages.refetch()}
          retrying={pages.isFetching}
        />
      ) : tasks.length > 0 ? (
        <ul className="flex flex-col">
          {tasks.map((task) => (
            <PublicTaskRow key={task.ref} token={token} task={task} />
          ))}
        </ul>
      ) : null}
      {pages.isFetchNextPageError ? (
        <PublicError
          error={pages.error}
          onRetry={() => void pages.fetchNextPage()}
          retrying={pages.isFetchingNextPage}
        />
      ) : null}
      {pages.hasNextPage && !pages.isFetchNextPageError ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          pending={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          {t("share.showMore")}
        </Button>
      ) : null}
    </section>
  );
}

/** A task's public page: properties, description, parent and subtasks. */
export function PublicTaskView({
  token,
  task,
  statusName,
}: {
  token: string;
  task: PublicTaskDetail;
  statusName: string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <article className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        {task.parent ? (
          <Link
            to="/share/$token/t/$ref"
            params={{ token, ref: task.parent.ref }}
            className="self-start text-sm text-muted hover:text-ink hover:underline"
          >
            <span className="font-mono">{task.parent.ref}</span> {task.parent.title}
          </Link>
        ) : null}
        <p className="font-mono text-sm text-muted">{task.ref}</p>
        <h1 className="text-2xl font-semibold break-words text-ink">{task.title}</h1>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">{t("tasks.statusLabel")}</dt>
          <dd className="text-ink">{statusName ?? "—"}</dd>
          <dt className="text-muted">{t("tasks.priorityLabel")}</dt>
          <dd>
            <PriorityBadge priority={task.priority} />
          </dd>
          <dt className="text-muted">{t("tasks.dueDateLabel")}</dt>
          <dd className="text-ink">{task.dueDate ?? t("tasks.noDueDate")}</dd>
        </dl>
        <Progress done={task.progress.done} total={task.progress.total} />
        <PublicLabels labels={task.labels} />
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold text-ink">{t("tasks.descriptionLabel")}</h2>
        {task.description ? (
          <MarkdownView source={task.description} />
        ) : (
          <p className="text-sm text-muted">{t("tasks.noDescription")}</p>
        )}
      </section>
      {task.subtasks.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-ink">{t("tasks.subtasks")}</h2>
          <ul className="flex flex-col">
            {task.subtasks.map((sub) => (
              <PublicTaskRow key={sub.ref} token={token} task={sub} />
            ))}
          </ul>
          {task.moreSubtasks > 0 ? (
            <p className="text-sm text-muted">
              {t("share.moreSubtasks", { count: task.moreSubtasks })}
            </p>
          ) : null}
        </section>
      ) : null}
    </article>
  );
}
