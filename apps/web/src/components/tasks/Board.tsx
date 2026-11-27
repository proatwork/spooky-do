/**
 * The project board (feature 003 User Story 1; contracts/ui-contract.md "Board"). Columns come
 * from the project's workflow template. Cards move by dragging (pointer, touch or keyboard, with
 * announcements) or with "Move to…". A move shows at once and goes back if the save fails.
 */
import {
  type Announcements,
  type CollisionDetection,
  closestCenter,
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import type { Column } from "../../lib/projects";
import {
  cacheTask,
  columnItems,
  columnTasksQuery,
  createTask,
  moveTask,
  type Task,
  type TaskPage,
  taskKeys,
} from "../../lib/tasks";
import { GripIcon, MoreIcon } from "../icons";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { CONTROL_CLASS, ErrorText } from "../ui/field";
import { Menu, MenuItem } from "../ui/menu";
import { Select } from "../ui/select";
import { ErrorState, Skeleton } from "../ui/states";
import { useArchiveTask } from "./ArchiveTask";
import { useCompleteParentGuard } from "./CompleteParent";
import { TaskCard } from "./TaskCard";

/** Pixels the pointer must travel before a press becomes a drag, so clicks still open tasks. */
const DRAG_DISTANCE_PX = 6;
/** Touch: hold this long before dragging, so the board still scrolls. */
const TOUCH_DELAY_MS = 200;
const TOUCH_TOLERANCE_PX = 6;
const COLUMN_PREFIX = "column:";

interface BoardProps {
  workspaceId: string;
  projectKey: string;
  columns: Column[];
  canEdit: boolean;
}

type Snapshot = [readonly unknown[], InfiniteData<TaskPage> | undefined][];

/**
 * Cards win over the column they're in, so a drop lands between cards; a column is the target
 * only when no card is, e.g. an empty column. The pointer uses what's under it; the keyboard,
 * which has no pointer, the nearest card.
 */
const collision: CollisionDetection = (args) => {
  const isColumn = (id: string | number) => String(id).startsWith(COLUMN_PREFIX);
  const cards = args.droppableContainers.filter((c) => !isColumn(c.id));
  const columnsOnly = args.droppableContainers.filter((c) => isColumn(c.id));
  if (args.pointerCoordinates) {
    const onCard = pointerWithin({ ...args, droppableContainers: cards });
    if (onCard.length > 0) return onCard;
    const onColumn = pointerWithin({ ...args, droppableContainers: columnsOnly });
    if (onColumn.length > 0) return onColumn;
    return closestCorners({ ...args, droppableContainers: columnsOnly });
  }
  const nearest = closestCenter({ ...args, droppableContainers: cards });
  return nearest.length > 0
    ? nearest
    : closestCorners({ ...args, droppableContainers: columnsOnly });
};

export function Board({ workspaceId, projectKey, columns, canEdit }: BoardProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [active, setActive] = useState<Task | null>(null);
  const [moving, setMoving] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const complete = useCompleteParentGuard();
  const archive = useArchiveTask(workspaceId, projectKey);
  /** Where the card was last announced as being over; the drop announces the same place. */
  const lastOver = useRef<{ column: string; position: number; total: number } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: TOUCH_DELAY_MS, tolerance: TOUCH_TOLERANCE_PX },
    }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const columnKey = (columnId: string) => taskKeys.column(workspaceId, projectKey, columnId);
  const itemsOf = (columnId: string) =>
    columnItems(queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey(columnId)));
  const columnOf = (id: string) => columns.find((c) => c.id === id);
  const columnName = (id: string) => columnOf(id)?.name ?? "";
  const findTask = (id: string) => {
    for (const c of columns) {
      const task = itemsOf(c.id).find((x) => x.id === id);
      if (task) return task;
    }
    return undefined;
  };

  /** Where a drop lands: the target column and the task's index in it. */
  function target(overId: string | number, activeId: string) {
    const over = String(overId);
    if (over.startsWith(COLUMN_PREFIX)) {
      const columnId = over.slice(COLUMN_PREFIX.length);
      return { columnId, index: itemsOf(columnId).filter((x) => x.id !== activeId).length };
    }
    const overTask = findTask(over);
    if (!overTask) return null;
    // With the moving task taken out, inserting at the hovered card's original index lands
    // after it when moving down a column and before it otherwise (dnd-kit's arrayMove).
    const index = itemsOf(overTask.columnId).findIndex((x) => x.id === over);
    return { columnId: overTask.columnId, index };
  }

  /** Places `task` at `index` of `columnId` in the cache; returns what to restore on failure. */
  function place(
    task: Task,
    columnId: string,
    index: number,
  ): { snapshot: Snapshot; list: Task[] } {
    const snapshot: Snapshot = columns.map((c) => [
      columnKey(c.id),
      queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey(c.id)),
    ]);
    const category = columns.find((c) => c.id === columnId)?.category ?? task.statusCategory;
    const moved = { ...task, columnId, statusCategory: category };
    let list: Task[] = [];
    for (const c of columns) {
      queryClient.setQueryData<InfiniteData<TaskPage>>(columnKey(c.id), (old) => {
        if (!old) return old;
        const without = columnItems(old).filter((x) => x.id !== task.id);
        if (c.id !== columnId) return rebuild(old, without);
        const next = [...without.slice(0, index), moved, ...without.slice(index)];
        list = next;
        return rebuild(old, next);
      });
    }
    return { snapshot, list };
  }

  async function move(task: Task, columnId: string, index: number) {
    setError(null);
    const { snapshot, list } = place(task, columnId, index);
    const at = list.findIndex((x) => x.id === task.id);
    // The end of the loaded cards isn't the column's end while pages remain: let the server
    // put it last.
    const morePages =
      queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey(columnId))?.pages.at(-1)
        ?.nextCursor != null;
    const toEnd = at === list.length - 1 && morePages;
    try {
      const { task: saved } = await moveTask(workspaceId, task.ref, {
        columnId,
        before: toEnd ? null : (list[at - 1]?.ref ?? null),
        after: toEnd ? null : (list[at + 1]?.ref ?? null),
      });
      cacheTask(queryClient, workspaceId, projectKey, saved);
      // Done-ness changed: the ancestors' progress on other cards and pages changed too.
      if (saved.parentId && saved.statusCategory !== task.statusCategory) {
        void queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, projectKey) });
        void queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
      }
    } catch (e) {
      for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
      setError(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
    }
  }

  function onDragStart({ active: a }: DragStartEvent) {
    lastOver.current = null;
    setActive(findTask(String(a.id)) ?? null);
  }

  function onDragEnd({ active: a, over }: DragEndEvent) {
    setActive(null);
    const task = findTask(String(a.id));
    if (!task || !over) return;
    const to = target(over.id, task.id);
    if (!to) return;
    const from = itemsOf(task.columnId).findIndex((x) => x.id === task.id);
    if (to.columnId === task.columnId && to.index === from) return;
    complete.guard(task, columnOf(to.columnId), () => move(task, to.columnId, to.index));
  }

  const positionOf = (overId: string | number | undefined, activeId: string) => {
    const to = overId === undefined ? null : target(overId, activeId);
    if (!to) return null;
    return {
      column: columnName(to.columnId),
      position: to.index + 1,
      total: itemsOf(to.columnId).filter((x) => x.id !== activeId).length + 1,
    };
  };

  const titleOf = (id: string | number) => findTask(String(id))?.title ?? "";
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => t("board.pickedUp", { task: titleOf(a.id) }),
    onDragOver: ({ active: a, over }) => {
      const p = positionOf(over?.id, String(a.id));
      lastOver.current = p;
      return p ? t("board.over", { task: titleOf(a.id), ...p }) : undefined;
    },
    onDragEnd: ({ active: a }) => {
      const p = lastOver.current;
      lastOver.current = null;
      return p ? t("board.dropped", { task: titleOf(a.id), ...p }) : undefined;
    },
    onDragCancel: ({ active: a }) => t("board.cancelled", { task: titleOf(a.id) }),
  };

  return (
    <section aria-label={t("board.label")} className="flex min-w-0 flex-col gap-3">
      {error ? <ErrorText>{error}</ErrorText> : null}
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: t("board.instructions") },
        }}
      >
        {/* `relative` keeps visually hidden labels in off-screen columns inside the scroller. */}
        <div className="relative -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0">
          {columns.map((column) => (
            <BoardColumn
              key={column.id}
              workspaceId={workspaceId}
              projectKey={projectKey}
              column={column}
              canEdit={canEdit}
              onMoveTo={setMoving}
              onArchive={archive.request}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? <TaskCard task={active} workspaceId={workspaceId} dragging /> : null}
        </DragOverlay>
      </DndContext>
      {moving ? (
        <MoveToDialog
          task={moving}
          columns={columns}
          onClose={() => setMoving(null)}
          onMove={(columnId) => {
            const task = moving;
            setMoving(null);
            complete.guard(task, columnOf(columnId), () =>
              move(task, columnId, itemsOf(columnId).filter((x) => x.id !== task.id).length),
            );
          }}
        />
      ) : null}
      {complete.dialog}
      {archive.dialog}
    </section>
  );
}

/** Puts a flat list back into the cache's pages, keeping the cursors. */
function rebuild(old: InfiniteData<TaskPage>, items: Task[]): InfiniteData<TaskPage> {
  const pages = old.pages.map((p, i) => ({
    ...p,
    items: i === 0 ? items : [],
  }));
  return { ...old, pages };
}

function BoardColumn({
  workspaceId,
  projectKey,
  column,
  canEdit,
  onMoveTo,
  onArchive,
}: {
  workspaceId: string;
  projectKey: string;
  column: Column;
  canEdit: boolean;
  onMoveTo: (task: Task) => void;
  onArchive: (task: Task) => void;
}) {
  const { t } = useTranslation();
  const query = useInfiniteQuery(columnTasksQuery(workspaceId, projectKey, column.id));
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN_PREFIX}${column.id}` });
  const items = columnItems(query.data);
  const headingId = `column-${column.id}`;

  return (
    <div
      ref={setNodeRef}
      className={`flex w-72 shrink-0 snap-start flex-col gap-2 rounded-lg border p-2 ${isOver ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}
    >
      <h2 className="flex items-center justify-between px-1 pt-1 text-sm font-semibold text-ink">
        <span id={headingId}>{column.name}</span>
        <span className="text-xs font-normal text-muted">{query.data ? items.length : ""}</span>
      </h2>
      {query.isError && !query.data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      ) : !query.data ? (
        <Skeleton rows={2} />
      ) : (
        <SortableContext items={items.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          <ul aria-labelledby={headingId} className="flex min-h-12 flex-col gap-2">
            {items.map((task) => (
              <SortableCard
                key={task.id}
                task={task}
                workspaceId={workspaceId}
                canEdit={canEdit}
                onMoveTo={onMoveTo}
                onArchive={onArchive}
              />
            ))}
          </ul>
          {items.length === 0 ? (
            <p className="px-1 text-sm text-muted">{t("board.emptyColumn")}</p>
          ) : null}
        </SortableContext>
      )}
      {query.hasNextPage ? (
        <Button
          variant="ghost"
          size="sm"
          pending={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {t("board.loadMore")}
        </Button>
      ) : null}
      {canEdit ? (
        <QuickAdd workspaceId={workspaceId} projectKey={projectKey} column={column} />
      ) : null}
    </div>
  );
}

function SortableCard({
  task,
  workspaceId,
  canEdit,
  onMoveTo,
  onArchive,
}: {
  task: Task;
  workspaceId: string;
  canEdit: boolean;
  onMoveTo: (task: Task) => void;
  onArchive: (task: Task) => void;
}) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: !canEdit });
  // Pointer and touch drag the whole card; the keyboard drags with the handle, so Enter on the
  // task's link still opens it and the card isn't a button wrapped around a link.
  const { onKeyDown, ...pointer } = listeners ?? {};
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
      }}
      className={`rounded-md ${isDragging ? "opacity-40" : ""}`}
      {...(canEdit ? pointer : {})}
    >
      <TaskCard
        task={task}
        workspaceId={workspaceId}
        handle={
          canEdit ? (
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              onKeyDown={onKeyDown as React.KeyboardEventHandler<HTMLButtonElement> | undefined}
              aria-label={t("board.moveToTitle", { task: task.ref })}
              className="-my-1 -ml-1 inline-flex min-h-6 min-w-6 shrink-0 cursor-grab items-center justify-center rounded-sm text-muted hover:bg-hover"
            >
              <GripIcon />
            </button>
          ) : null
        }
        actions={
          canEdit ? (
            <Menu
              label={t("board.taskActions")}
              align="end"
              triggerClassName="min-h-7 px-1"
              trigger={<MoreIcon />}
            >
              <MenuItem onClick={() => onMoveTo(task)}>{t("board.moveTo")}</MenuItem>
              <MenuItem onClick={() => onArchive(task)}>{t("tasks.archiveAction")}</MenuItem>
            </Menu>
          ) : null
        }
      />
    </li>
  );
}

/** "New task in {column}": type a title, press Enter, type the next one (US1 scenario 2). */
function QuickAdd({
  workspaceId,
  projectKey,
  column,
}: {
  workspaceId: string;
  projectKey: string;
  column: Column;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { task } = await createTask(workspaceId, projectKey, {
        title: value,
        columnId: column.id,
      });
      queryClient.setQueryData<InfiniteData<TaskPage>>(
        taskKeys.column(workspaceId, projectKey, column.id),
        (old) => (old ? rebuild(old, [...columnItems(old), task]) : old),
      );
      setTitle("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("tasks.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <label className="sr-only" htmlFor={`add-${column.id}`}>
        {t("board.addTaskLabel", { column: column.name })}
      </label>
      <input
        id={`add-${column.id}`}
        value={title}
        maxLength={300}
        placeholder={t("board.addTask")}
        aria-busy={busy || undefined}
        onChange={(e) => setTitle(e.target.value)}
        className={`${CONTROL_CLASS} border-dashed bg-transparent`}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
    </form>
  );
}

/** The non-drag way to move a card (spec FR-024): pick a column, the card goes to its end. */
function MoveToDialog({
  task,
  columns,
  onClose,
  onMove,
}: {
  task: Task;
  columns: Column[];
  onClose: () => void;
  onMove: (columnId: string) => void;
}) {
  const { t } = useTranslation();
  const [columnId, setColumnId] = useState(task.columnId);
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t("board.moveToTitle", { task: task.ref })}
    >
      <Select
        label={t("board.columnLabel")}
        value={columnId}
        onChange={(e) => setColumnId(e.target.value)}
      >
        {columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <DialogActions>
        <Button variant="secondary" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button onClick={() => onMove(columnId)}>{t("board.move")}</Button>
      </DialogActions>
    </Dialog>
  );
}
