/**
 * A task on the board, laid out like Kaneo's (feature 005 FR-015; feature 003 FR-012): for a
 * subtask the "↗ {parent}" line, then the number and title as one link with the assignees in the
 * corner, then quiet chips for priority, subtask progress, comments (feature 004 FR-007) and the
 * due date ("Overdue" in text).
 */
import { isDoneCategory, type Priority } from "@ppm/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDueDate, isOverdue } from "../../lib/due-date";
import { useTaskLabels } from "../../lib/labels";
import { TaskDrawerLink } from "../../lib/task-drawer";
import { isPendingTask, type Task } from "../../lib/tasks";
import { CalendarIcon, CommentIcon, ParentIcon, PriorityIcon, SubtasksIcon } from "../icons";
import { LabelChips } from "../labels/LabelChips";
import { PRIORITY_LEVEL, usePriorityLabel } from "../ui/priority";
import { Assignees } from "./Assignees";

export function DueDate({ task }: { task: Pick<Task, "dueDate" | "statusCategory"> }) {
  const { t, i18n } = useTranslation();
  if (!task.dueDate) return null;
  const overdue = isOverdue(task.dueDate, isDoneCategory(task.statusCategory));
  return (
    <span
      className={`inline-flex min-h-5 items-center gap-1 rounded-md border border-line px-1.5 text-xs ${overdue ? "font-semibold text-danger" : "text-muted"}`}
    >
      <CalendarIcon size={14} className="shrink-0" />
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
      className="inline-flex min-h-5 items-center gap-1 rounded-md border border-line px-1.5 text-xs text-muted"
    >
      <CommentIcon size={14} className="shrink-0" />
      <span aria-hidden="true">{count}</span>
    </span>
  );
}

/**
 * Where a subtask card sits (research R16, constitution XII): "↗ {parent}", or
 * "{top} › … › {parent}" for a longer chain. The full chain is the accessible text, and replaces
 * the short form while the card is hovered or has keyboard focus, wrapping instead of truncating.
 */
export function TaskPath({ task }: { task: Pick<Task, "ancestors"> }) {
  if (task.ancestors.length === 0) return null;
  const titles = task.ancestors.map((a) => a.title);
  const full = titles.join(" › ");
  const short = titles.length > 2 ? `${titles[0]} › … › ${titles.at(-1)}` : full;
  return (
    <span className="flex min-w-0 items-start gap-1 text-xs text-muted">
      <ParentIcon size={14} className="mt-px shrink-0" />
      {short === full ? (
        // Nothing to shorten: one line, which wraps instead of truncating on hover and focus.
        <span className="min-w-0 truncate group-focus-within:whitespace-normal group-hover:whitespace-normal">
          {full}
        </span>
      ) : (
        <span className="min-w-0">
          <span
            aria-hidden="true"
            className="block truncate group-focus-within:hidden group-hover:hidden"
          >
            {short}
          </span>
          <span className="sr-only break-words group-focus-within:not-sr-only group-hover:not-sr-only">
            {full}
          </span>
        </span>
      )}
    </span>
  );
}

/** A small, quiet chip on a card, named for screen readers (contracts/ui-contract.md "Board"). */
function Chip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex min-h-5 items-center gap-1 rounded-md border border-line px-1.5 text-xs text-muted"
    >
      {children}
    </span>
  );
}

export function TaskCard({
  task,
  actions,
  handle,
  dragging = false,
}: {
  task: Task;
  actions?: ReactNode;
  /** The keyboard drag handle, before the title. */
  handle?: ReactNode;
  dragging?: boolean;
}) {
  const { t } = useTranslation();
  const priorityLabel = usePriorityLabel();
  const priority = task.priority as Priority;
  const labels = useTaskLabels(task.labelIds);
  return (
    <div
      className={`group relative flex flex-col gap-2 rounded-lg border border-line bg-surface-raised p-3 text-sm shadow-xs transition-shadow duration-150 ${dragging ? "shadow-lg" : "hover:border-line-strong"}`}
    >
      <TaskPath task={task} />
      <div className="flex items-start gap-2">
        {handle ? <div className="relative z-10">{handle}</div> : null}
        {isPendingTask(task) ? (
          // Shown at once while it saves; it gets its number and link a moment later.
          <span aria-busy="true" className="min-w-0 flex-1 text-muted">
            <span className="break-words">{task.title}</span>
          </span>
        ) : (
          <TaskDrawerLink
            taskRef={task.ref}
            className="flex min-w-0 flex-1 flex-col gap-0.5 text-ink no-underline after:absolute after:inset-0 hover:underline"
            draggable={false}
          >
            <span className="font-mono text-xs text-muted">{task.ref}</span>{" "}
            <span className="break-words">{task.title}</span>
          </TaskDrawerLink>
        )}
        <div className="relative z-10 shrink-0">
          <Assignees assignees={task.assignees} />
        </div>
        {actions ? <div className="relative z-10 -my-1 -mr-1 shrink-0">{actions}</div> : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
        {priority !== "none" ? (
          <Chip label={t("board.priorityChip", { priority: priorityLabel(priority) })}>
            <PriorityIcon level={PRIORITY_LEVEL[priority]} size={14} className="text-ink" />
          </Chip>
        ) : null}
        {task.progress.total > 0 ? (
          <Chip label={t("tasks.progress", task.progress)}>
            <SubtasksIcon size={14} />
            <span aria-hidden="true" className="tabular-nums">
              {t("subtasks.progress", task.progress)}
            </span>
          </Chip>
        ) : null}
        <CommentCount count={task.commentCount} />
        <DueDate task={task} />
      </div>
      <LabelChips labels={labels} compact />
    </div>
  );
}
