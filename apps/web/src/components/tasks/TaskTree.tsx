/**
 * The list view (feature 003 FR-020, FR-022): tasks as nested lists, each level sorted among
 * siblings, every parent expandable and collapsible. Expanded rows are remembered in this browser.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useTaskLabels } from "../../lib/labels";
import { type Column, rememberExpanded, rememberedExpanded } from "../../lib/projects";
import { TaskDrawerLink } from "../../lib/task-drawer";
import { childrenQuery, columnItems, type ListSort, type Task } from "../../lib/tasks";
import { ChevronIcon } from "../icons";
import { LabelChips } from "../labels/LabelChips";
import { UserAvatar } from "../UserAvatar";
import { Button } from "../ui/button";
import { PriorityBadge } from "../ui/priority";
import { Progress } from "../ui/progress";
import { Select } from "../ui/select";
import { ErrorState, Skeleton } from "../ui/states";
import { CommentCount, DueDate } from "./TaskCard";

const SORTS: ListSort[] = ["number", "title", "status", "priority", "dueDate"];
const AVATAR_PX = 20;

interface TreeProps {
  workspaceId: string;
  projectId: string;
  projectKey: string;
  columns: Column[];
}

export function TaskTree({ workspaceId, projectId, projectKey, columns }: TreeProps) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<ListSort>("number");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [expanded, setExpanded] = useState(() => rememberedExpanded(projectId));

  function toggle(id: string) {
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      rememberExpanded(projectId, next);
      return next;
    });
  }

  const sortName: Record<ListSort, string> = {
    number: t("projects.sorts.number"),
    title: t("projects.sorts.title"),
    status: t("projects.sorts.status"),
    priority: t("projects.sorts.priority"),
    dueDate: t("projects.sorts.dueDate"),
  };

  return (
    <section aria-label={t("projects.tasksLabel")} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Select
            label={t("projects.sortLabel")}
            value={sort}
            onChange={(e) => setSort(e.target.value as ListSort)}
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {sortName[s]}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-40">
          <Select
            label={t("projects.orderLabel")}
            value={order}
            onChange={(e) => setOrder(e.target.value as "asc" | "desc")}
          >
            <option value="asc">{t("projects.ascending")}</option>
            <option value="desc">{t("projects.descending")}</option>
          </Select>
        </div>
      </div>
      <div className="rounded-lg border border-line bg-surface-raised">
        <Level
          parent="root"
          depth={1}
          {...{ workspaceId, projectKey, columns, sort, order, expanded, toggle }}
        />
      </div>
    </section>
  );
}

function Level({
  parent,
  depth,
  workspaceId,
  projectKey,
  columns,
  sort,
  order,
  expanded,
  toggle,
}: {
  parent: string;
  depth: number;
  workspaceId: string;
  projectKey: string;
  columns: Column[];
  sort: ListSort;
  order: "asc" | "desc";
  expanded: Set<string>;
  toggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const query = useInfiniteQuery(childrenQuery(workspaceId, projectKey, parent, sort, order));
  const items = columnItems(query.data);
  if (query.isError && !query.data) {
    return (
      <div className="p-3">
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }
  if (!query.data) {
    return (
      <div className="p-3">
        <Skeleton rows={depth === 1 ? 3 : 1} />
      </div>
    );
  }
  if (items.length === 0 && depth === 1) {
    return <p className="p-4 text-sm text-muted">{t("board.emptyColumn")}</p>;
  }
  return (
    <>
      <ul className={depth === 1 ? "divide-y divide-line" : "border-t border-line"}>
        {items.map((task) => (
          <Row
            key={task.id}
            task={task}
            depth={depth}
            {...{ workspaceId, projectKey, columns, sort, order, expanded, toggle }}
          />
        ))}
      </ul>
      {query.hasNextPage ? (
        <div className="p-2">
          <Button
            variant="ghost"
            size="sm"
            pending={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {t("board.loadMore")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function Row({
  task,
  depth,
  ...rest
}: {
  task: Task;
  depth: number;
  workspaceId: string;
  projectKey: string;
  columns: Column[];
  sort: ListSort;
  order: "asc" | "desc";
  expanded: Set<string>;
  toggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const hasChildren = task.progress.total > 0;
  const open = rest.expanded.has(task.id);
  const column = rest.columns.find((c) => c.id === task.columnId);
  const labels = useTaskLabels(task.labelIds);
  return (
    <li>
      <div
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-3 hover:bg-hover"
        style={{ paddingLeft: `${0.75 + (depth - 1) * 1.5}rem` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={t(open ? "tasks.collapse" : "tasks.expand", { task: task.ref })}
            onClick={() => rest.toggle(task.id)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-pressed"
          >
            <ChevronIcon className={open ? "" : "-rotate-90"} />
          </button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <TaskDrawerLink
          taskRef={task.ref}
          className="min-w-0 flex-1 text-sm text-ink no-underline hover:underline"
        >
          <span className="mr-1.5 font-mono text-xs text-muted">{task.ref}</span>{" "}
          <span className="break-words">{task.title}</span>
        </TaskDrawerLink>
        <span className="text-xs text-muted">{column?.name}</span>
        <LabelChips labels={labels} compact />
        <PriorityBadge priority={task.priority} compact />
        <DueDate task={task} />
        <Progress done={task.progress.done} total={task.progress.total} />
        <CommentCount count={task.commentCount} />
        {task.assignees.length > 0 ? (
          <span className="flex -space-x-1.5">
            {task.assignees.slice(0, 3).map((a) => (
              <span
                key={a.userId}
                title={a.name}
                className="rounded-full ring-2 ring-surface-raised"
              >
                <UserAvatar name={a.name} image={a.image} size={AVATAR_PX} />
                <span className="sr-only">{a.name}</span>
              </span>
            ))}
          </span>
        ) : null}
      </div>
      {hasChildren && open ? <Level parent={task.ref} depth={depth + 1} {...rest} /> : null}
    </li>
  );
}
