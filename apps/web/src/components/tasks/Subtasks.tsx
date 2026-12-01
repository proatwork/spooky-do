/**
 * A task's Subtasks section, as Kaneo's (feature 005 research R15, FR-007b, FR-007c): a header
 * "Subtasks" with "{done}/{total}" over all descendants and a "+" that opens an inline field, and
 * one row per subtask with a done checkbox, its status icon, its title linking to its full page,
 * and its assignees, which those who may edit change from the row. Ticking moves the subtask to
 * the project's first done column (to-do when unticked), asking first when it has open subtasks of
 * its own (feature 003).
 */
import { isDoneCategory, MAX_DEPTH, MAX_TASK_TITLE_LENGTH, type StatusCategory } from "@ppm/shared";
import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { type Column, type Project, projectKeys } from "../../lib/projects";
import {
  adjustColumnTotal,
  childrenQuery,
  columnItems,
  createTask,
  holdLoads,
  moveTask,
  setAssignees,
  type Task,
  type TaskPage,
  taskKeys,
  withItems,
} from "../../lib/tasks";
import { membersQuery, peopleOf } from "../../lib/workspaces";
import { PlusIcon, StatusIcon } from "../icons";
import { Button } from "../ui/button";
import { CONTROL_CLASS, ErrorText } from "../ui/field";
import { PeoplePicker, type Person } from "../ui/people-picker";
import { ErrorState, Skeleton } from "../ui/states";
import { Assignees } from "./Assignees";
import { useCompleteParentGuard } from "./CompleteParent";

/** Where ticking (done) or unticking (to do) moves a subtask, by category, in template order. */
const TARGETS: Record<"done" | "open", StatusCategory[]> = {
  done: ["done", "cancelled"],
  open: ["todo", "backlog", "in_progress"],
};

export function targetColumn(columns: readonly Column[], done: boolean): Column | undefined {
  for (const category of TARGETS[done ? "done" : "open"]) {
    const column = columns.find((c) => c.category === category);
    if (column) return column;
  }
  return undefined;
}

export function Subtasks({
  workspaceId,
  project,
  task,
  columns,
  editable,
  headingLevel = 2,
}: {
  workspaceId: string;
  project: Project;
  task: Task;
  columns: Column[];
  editable: boolean;
  /** One level below the task's title: 2 on the full page, 3 in the drawer. */
  headingLevel?: 2 | 3;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const headingId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const fieldId = useId();
  const query = childrenQuery(workspaceId, project.key, task.ref);
  const children = useInfiniteQuery(query);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const complete = useCompleteParentGuard();
  const members = useQuery({ ...membersQuery(workspaceId), enabled: editable });
  const people: Person[] = peopleOf(members.data).map((m) => ({
    userId: m.userId,
    name: m.name,
    image: m.image,
    inWorkspace: true,
  }));
  const items = columnItems(children.data);
  const canAdd = editable && task.depth < MAX_DEPTH;
  // The field takes focus when it opens.
  useEffect(() => {
    if (adding) field.current?.focus();
  }, [adding]);

  /** The subtask, its parent's progress, the board and the ancestors' pages all change. */
  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, project.key) });
    await queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
  }

  function close() {
    setAdding(false);
    setTitle("");
    setError(null);
    plus.current?.focus();
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    // On a board that shows subtasks, the new card goes to the top of its column (FR-016).
    const top = project.showSubtasksOnBoard;
    try {
      const { task: created } = await createTask(workspaceId, project.key, {
        title: value,
        parent: task.ref,
        ...(top ? { position: "top" as const } : {}),
      });
      setTitle("");
      const columnKey = taskKeys.column(workspaceId, project.key, created.columnId);
      queryClient.setQueryData<InfiniteData<TaskPage>>(query.queryKey, (old) =>
        old ? withFirstPage(old, (items) => [...items, created]) : old,
      );
      if (top) {
        // The create response has no ancestors yet; the card shows its "↗ parent" line at once.
        const card: Task = {
          ...created,
          ancestors: [
            ...task.ancestors,
            { id: task.id, ref: task.ref, number: task.number, title: task.title },
          ],
        };
        queryClient.setQueryData<InfiniteData<TaskPage>>(columnKey, (old) =>
          old ? withFirstPage(old, (items) => [card, ...items]) : old,
        );
        adjustColumnTotal(queryClient, workspaceId, project.key, created.columnId, 1);
      }
      // The task is already saved: refresh() below replaces any older refetch still on its way
      // (TanStack cancels a refetch an invalidation overtakes), so nothing needs holding.
      field.current?.focus();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("tasks.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  /** Shows a change to one subtask at once, saves it, and puts the row back if the save fails. */
  /**
   * A subtask's saves run one after another (the people picker sends one per click, each with the
   * whole list), so an older one can't land last. A later save that succeeds carries every earlier
   * change; when the last one ends after a failure, the row goes back and the error shows.
   */
  const rowSaves = useRef(
    new Map<
      string,
      {
        last: Promise<void>;
        pending: number;
        failure: string | null;
        before: InfiniteData<TaskPage> | undefined;
      }
    >(),
  );

  /** Shows a change to one subtask at once, saves it, and reloads once its saves have ended. */
  function changeChild(child: Task, shown: Partial<Task>, save: () => Promise<unknown>) {
    setError(null);
    const before = queryClient.getQueryData<InfiniteData<TaskPage>>(query.queryKey);
    queryClient.setQueryData<InfiniteData<TaskPage>>(query.queryKey, (old) =>
      old
        ? withFirstPage(old, (items) =>
            items.map((i) => (i.id === child.id ? { ...i, ...shown } : i)),
          )
        : old,
    );
    const reload = holdLoads(queryClient, [query.queryKey]);
    const row = rowSaves.current.get(child.id) ?? {
      last: Promise.resolve(),
      pending: 0,
      failure: null,
      before,
    };
    rowSaves.current.set(child.id, row);
    row.pending++;
    row.last = row.last.then(async () => {
      try {
        await save();
        row.failure = null;
      } catch (err) {
        row.failure = err instanceof ApiError ? err.message : t("tasks.saveFailed");
      } finally {
        reload();
      }
      if (--row.pending > 0) return;
      rowSaves.current.delete(child.id);
      if (row.failure !== null) {
        queryClient.setQueryData(query.queryKey, row.before);
        setError(row.failure);
      }
      await refresh();
    });
    return row.last;
  }

  function tick(child: Task, column: Column) {
    // No neighbours: the subtask goes to the end of its new column, as "Move to…" does.
    return changeChild(child, { columnId: column.id, statusCategory: column.category }, () =>
      moveTask(workspaceId, child.ref, { columnId: column.id }),
    );
  }

  function assign(child: Task, next: Person[]) {
    return changeChild(child, { assignees: next }, () =>
      setAssignees(
        workspaceId,
        child.ref,
        next.map((p) => p.userId),
      ),
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Heading id={headingId} className="text-base font-semibold text-ink">
          {t("tasks.subtasks")}
        </Heading>
        <span className="text-sm text-muted tabular-nums">
          {t("subtasks.progress", { done: task.progress.done, total: task.progress.total })}
        </span>
        {canAdd ? (
          <button
            ref={plus}
            type="button"
            aria-label={t("tasks.addSubtask")}
            aria-expanded={adding}
            onClick={() => setAdding(true)}
            className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
          >
            <PlusIcon />
          </button>
        ) : null}
      </div>

      {children.isError && !children.data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => children.refetch()}
          retrying={children.isFetching}
        />
      ) : !children.data ? (
        <Skeleton rows={2} />
      ) : items.length === 0 && !adding ? (
        <p className="text-sm text-muted">{t("tasks.noSubtasks")}</p>
      ) : items.length > 0 ? (
        <ul className="flex flex-col">
          {items.map((child) => {
            const done = isDoneCategory(child.statusCategory);
            const target = targetColumn(columns, !done);
            const status = columns.find((c) => c.id === child.columnId);
            return (
              <li
                key={child.id}
                className="flex min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover"
              >
                {editable && target ? (
                  <input
                    type="checkbox"
                    checked={done}
                    aria-label={t(done ? "subtasks.markNotDone" : "subtasks.markDone", {
                      task: child.title,
                    })}
                    onChange={() => complete.guard(child, target, () => tick(child, target))}
                    className="shrink-0"
                  />
                ) : null}
                <StatusIcon category={child.statusCategory} className="shrink-0 text-muted" />
                <span className="sr-only">{status?.name}</span>
                <Link
                  to="/workspace/$id/t/$ref"
                  params={{ id: workspaceId, ref: child.ref }}
                  className={`min-w-0 flex-1 text-sm break-words no-underline hover:underline ${done ? "text-muted line-through" : "text-ink"}`}
                >
                  {child.title}
                </Link>
                {editable ? (
                  <PeoplePicker
                    label={t("tasks.assigneesLabel")}
                    triggerLabel={t("subtasks.assignees", {
                      task: child.title,
                      names: child.assignees.map((p) => p.name).join(", ") || t("tasks.unassigned"),
                    })}
                    triggerClassName="inline-flex shrink-0 items-center rounded-full p-0.5 hover:bg-surface-raised"
                    trigger={<Assignees assignees={child.assignees} />}
                    people={people}
                    value={child.assignees}
                    onChange={(next) => void assign(child, next)}
                  />
                ) : (
                  <Assignees assignees={child.assignees} />
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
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

      {canAdd && adding ? (
        <form onSubmit={add} className="flex flex-col gap-2">
          <label htmlFor={fieldId} className="sr-only">
            {t("tasks.addSubtask")}
          </label>
          <input
            ref={field}
            id={fieldId}
            value={title}
            maxLength={MAX_TASK_TITLE_LENGTH}
            aria-busy={busy || undefined}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // Closes the field only; the drawer around it stays open.
                e.stopPropagation();
                close();
              }
            }}
            className={CONTROL_CLASS}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" pending={busy}>
              {t("subtasks.add")}
            </Button>
          </div>
        </form>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {complete.dialog}
    </section>
  );
}

const withFirstPage = (old: InfiniteData<TaskPage>, change: (items: Task[]) => Task[]) =>
  withItems(old, change(columnItems(old)));
