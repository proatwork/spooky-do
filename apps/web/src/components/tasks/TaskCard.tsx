/**
 * A task on the board (feature 003 FR-012): number and title as one link, then assignees,
 * priority, due date ("Overdue" in text), for parents subtask progress, and the comment count
 * (feature 004 FR-007).
 */
import { isDoneCategory } from "@ppm/shared";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDueDate, isOverdue } from "../../lib/due-date";
import type { Task } from "../../lib/tasks";
import { CalendarIcon, CommentIcon } from "../icons";
import { UserAvatar } from "../UserAvatar";
import { PriorityBadge } from "../ui/priority";
import { Progress } from "../ui/progress";

const AVATAR_PX = 20;
const MAX_AVATARS = 3;

export function DueDate({ task }: { task: Pick<Task, "dueDate" | "statusCategory"> }) {
  const { t, i18n } = useTranslation();
  if (!task.dueDate) return null;
  const overdue = isOverdue(task.dueDate, isDoneCategory(task.statusCategory));
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs ${overdue ? "font-semibold text-danger" : "text-muted"}`}
    >
      <CalendarIcon className="shrink-0" />
      <time dateTime={task.dueDate}>{formatDueDate(task.dueDate, i18n.language)}</time>
      {overdue ? <span>{t("tasks.overdue")}</span> : null}
    </span>
  );
}

/** A task's live comments, when it has any (feature 004 FR-007). Named "{count} comments". */
export function CommentCount({ count }: { count: number }) {
  const { t } = useTranslation();
  if (count <= 0) return null;
  return (
    <span
      role="img"
      aria-label={t("comments.count", { count })}
      title={t("comments.count", { count })}
      className="inline-flex items-center gap-1 text-xs text-muted"
    >
      <CommentIcon className="shrink-0" />
      <span aria-hidden="true">{count}</span>
    </span>
  );
}

export function TaskPath({ task }: { task: Pick<Task, "ancestors"> }) {
  if (task.ancestors.length === 0) return null;
  const full = task.ancestors.map((a) => a.title).join(" › ");
  const top = task.ancestors[0]?.title;
  const parent = task.ancestors.at(-1)?.title;
  const short = task.ancestors.length > 2 ? `${top} › … › ${parent}` : full;
  return (
    <span className="block min-w-0 truncate text-xs text-muted" title={full}>
      {short === full ? (
        full
      ) : (
        <>
          <span aria-hidden="true">{short}</span>
          <span className="sr-only">{full}</span>
        </>
      )}
    </span>
  );
}

export function TaskCard({
  task,
  workspaceId,
  actions,
  handle,
  dragging = false,
}: {
  task: Task;
  workspaceId: string;
  actions?: ReactNode;
  /** The keyboard drag handle, before the title. */
  handle?: ReactNode;
  dragging?: boolean;
}) {
  const shown = task.assignees.slice(0, MAX_AVATARS);
  return (
    <div
      className={`group relative flex flex-col gap-2 rounded-md border border-line bg-surface-raised p-3 text-sm shadow-xs transition-shadow duration-150 ${dragging ? "shadow-lg" : "hover:border-line-strong"}`}
    >
      <TaskPath task={task} />
      <div className="flex items-start gap-2">
        {handle ? <div className="relative z-10">{handle}</div> : null}
        <Link
          to="/workspace/$id/t/$ref"
          params={{ id: workspaceId, ref: task.ref }}
          className="min-w-0 flex-1 text-ink no-underline after:absolute after:inset-0 hover:underline"
          draggable={false}
        >
          <span className="mr-1.5 font-mono text-xs text-muted">{task.ref}</span>{" "}
          <span className="break-words">{task.title}</span>
        </Link>
        {actions ? <div className="relative z-10 -my-1 -mr-1 shrink-0">{actions}</div> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
        <PriorityBadge priority={task.priority} compact />
        <DueDate task={task} />
        <Progress done={task.progress.done} total={task.progress.total} />
        <CommentCount count={task.commentCount} />
        {shown.length > 0 ? (
          <span className="ml-auto flex -space-x-1.5">
            {shown.map((a) => (
              <span
                key={a.userId}
                title={a.name}
                className="rounded-full ring-2 ring-surface-raised"
              >
                <UserAvatar name={a.name} image={a.image} size={AVATAR_PX} />
                <span className="sr-only">{a.name}</span>
              </span>
            ))}
            {task.assignees.length > MAX_AVATARS ? (
              <span className="pl-2.5 text-xs text-muted">
                +{task.assignees.length - MAX_AVATARS}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}
