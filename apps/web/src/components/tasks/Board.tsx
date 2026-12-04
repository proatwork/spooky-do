/**
 * The project board (feature 003 User Story 1; contracts/ui-contract.md "Board"). Columns come
 * from the project's workflow template. Cards move by dragging (pointer, touch or keyboard, with
 * announcements) or with "Move to…". A move shows at once and goes back if the save fails.
 *
 * A column being removed (feature 009 FR-014) shows just before the column its tasks are moving
 * to, until its last task has moved. Its cards can be dragged out; nothing can be dropped in.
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
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { type Column, type MovingColumn, type Project, projectKeys } from "../../lib/projects";
import {
  adjustColumnTotal,
  cacheTask,
  columnItems,
  columnTasksQuery,
  columnTotal,
  holdLoads,
  isPendingTask,
  moveTask,
  type Task,
  type TaskPage,
  taskKeys,
  withItems,
} from "../../lib/tasks";
import { GripIcon, MoreIcon } from "../icons";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { ErrorText } from "../ui/field";
import { Menu, MenuItem } from "../ui/menu";
import { Select } from "../ui/select";
import { ErrorState, Skeleton } from "../ui/states";
import { useArchiveTask } from "./ArchiveTask";
import { ColumnHeader, movingNoteId } from "./ColumnHeader";
import { useCompleteParentGuard } from "./CompleteParent";
import { NewTaskDialog } from "./NewTaskDialog";
import { TaskCard } from "./TaskCard";

/** Pixels the pointer must travel before a press becomes a drag, so clicks still open tasks. */
const DRAG_DISTANCE_PX = 6;
/** Touch: hold this long before dragging, so the board still scrolls. */
const TOUCH_DELAY_MS = 200;
const TOUCH_TOLERANCE_PX = 6;
const COLUMN_PREFIX = "column:";
/** The move answer when the target column started being removed (feature 009). */
const COLUMN_REMOVING = "COLUMN_REMOVING";

interface BoardProps {
  workspaceId: string;
  project: Project;
  columns: Column[];
  /** Columns being removed, each with the live column its tasks move to (feature 009). */
  movingColumns?: MovingColumn[];
  canEdit: boolean;
  /** Feature 010 FR-002: the board's filter; each column shows only matching tasks. */
  q?: string;
}

/** Live columns in order, each moving column just before the one its tasks go to. */
function boardOrder(columns: Column[], moving: MovingColumn[]) {
  const live = new Set(columns.map((c) => c.id));
  return [
    ...columns.flatMap((column) => [
      ...moving
        .filter((m) => m.movingTo === column.id)
        .map((m) => ({ column: m, movingTo: column })),
      { column, movingTo: undefined },
    ]),
    // Its target should always be live; if not, it still shows rather than hiding tasks.
    ...moving.filter((m) => !live.has(m.movingTo)).map((m) => ({ column: m, movingTo: undefined })),
  ];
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

export function Board({
  workspaceId,
  project,
  columns,
  movingColumns = [],
  canEdit,
  q = "",
}: BoardProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const projectKey = project.key;
  const [active, setActive] = useState<Task | null>(null);
  const [moving, setMoving] = useState<Task | null>(null);
  /** The column whose "+" opened the new-task dialog, and a count so each opening starts fresh. */
  const [adding, setAdding] = useState<{ column: Column; n: number } | null>(null);
  const opened = useRef(0);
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

  // Filtered columns have their own pages (feature 010): drags read and write the ones shown.
  const columnKey = (columnId: string) =>
    taskKeys.column(workspaceId, projectKey, columnId, q.trim());
  const itemsOf = (columnId: string) =>
    columnItems(queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey(columnId)));
  /** Every column with cards on screen: the live ones and those being removed. */
  const allColumns: (Column | MovingColumn)[] = [...columns, ...movingColumns];
  const columnOf = (id: string) => columns.find((c) => c.id === id);
  const isMoving = (id: string) => movingColumns.some((c) => c.id === id);
  const columnName = (id: string) => allColumns.find((c) => c.id === id)?.name ?? "";
  const findTask = (id: string) => {
    for (const c of allColumns) {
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
    const snapshot: Snapshot = allColumns.map((c) => [
      columnKey(c.id),
      queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey(c.id)),
    ]);
    const category = columns.find((c) => c.id === columnId)?.category ?? task.statusCategory;
    const moved = { ...task, columnId, statusCategory: category };
    let list: Task[] = [];
    for (const c of allColumns) {
      queryClient.setQueryData<InfiniteData<TaskPage>>(columnKey(c.id), (old) => {
        if (!old) return old;
        const without = columnItems(old).filter((x) => x.id !== task.id);
        if (c.id !== columnId) return withItems(old, without);
        const next = [...without.slice(0, index), moved, ...without.slice(index)];
        list = next;
        return withItems(old, next);
      });
    }
    // The headers' counts follow a move between columns (research R7).
    if (columnId !== task.columnId) {
      adjustColumnTotal(queryClient, workspaceId, projectKey, task.columnId, -1);
      adjustColumnTotal(queryClient, workspaceId, projectKey, columnId, 1);
    }
    return { snapshot, list };
  }

  async function move(task: Task, columnId: string, index: number) {
    setError(null);
    const { snapshot, list } = place(task, columnId, index);
    // An older refetch landing after the move would put the card back where it was.
    const reload = holdLoads(
      queryClient,
      allColumns.map((c) => columnKey(c.id)),
    );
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
      // Done-ness changed: the ancestors' progress on other cards and pages changed too. A
      // filtered board refetches too: the moved card may no longer match (feature 010 US2-6).
      if (q.trim() || (saved.parentId && saved.statusCategory !== task.statusCategory)) {
        void queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, projectKey) });
        void queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
      }
    } catch (e) {
      for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
      setError(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
      // The column started being removed since the board loaded: show it as such.
      if (e instanceof ApiError && e.code === COLUMN_REMOVING) {
        void queryClient.invalidateQueries({ queryKey: projectKeys.one(workspaceId, projectKey) });
      }
    } finally {
      reload();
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
    // A column being removed takes no tasks (spec Edge Cases); the card stays where it was.
    if (isMoving(to.columnId)) {
      setError(t("workflows.columnRemoving"));
      return;
    }
    // The column went away mid-drag (WORKFLOW_CHANGED): the card goes back where it started.
    if (!columnOf(to.columnId)) return;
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
          {boardOrder(columns, movingColumns).map(({ column, movingTo }) => (
            <BoardColumn
              key={column.id}
              workspaceId={workspaceId}
              projectKey={projectKey}
              column={column}
              moving={"movingTo" in column}
              movingTo={movingTo}
              canEdit={canEdit}
              q={q}
              onMoveTo={setMoving}
              onArchive={archive.request}
              onAdd={() => setAdding({ column, n: ++opened.current })}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? <TaskCard task={active} dragging /> : null}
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
      {adding ? (
        <NewTaskDialog
          // A fresh dialog per opening: nothing typed carries to another column (spec Edge Cases).
          key={adding.n}
          workspaceId={workspaceId}
          project={project}
          columns={columns}
          // Live columns only: after WORKFLOW_CHANGED the chosen one may be gone or moving.
          column={columnOf(adding.column.id) ?? columns[0] ?? adding.column}
          onClose={() => setAdding(null)}
        />
      ) : null}
      {complete.dialog}
      {archive.dialog}
    </section>
  );
}

function BoardColumn({
  workspaceId,
  projectKey,
  column,
  moving,
  movingTo,
  canEdit,
  onMoveTo,
  onArchive,
  onAdd,
  q,
}: {
  q: string;
  workspaceId: string;
  projectKey: string;
  column: Column;
  /** Being removed: no add button, and drops into it are refused. */
  moving: boolean;
  /** Where its tasks are going. */
  movingTo: Column | undefined;
  canEdit: boolean;
  onMoveTo: (task: Task) => void;
  onArchive: (task: Task) => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation();
  const query = useInfiniteQuery(columnTasksQuery(workspaceId, projectKey, column.id, q));
  // A moving column stays a drop target, so a drop on its empty space resolves to it and is
  // refused, instead of falling through to the nearest live column.
  const { setNodeRef, isOver: over } = useDroppable({ id: `${COLUMN_PREFIX}${column.id}` });
  const isOver = over && !moving;
  const items = columnItems(query.data);
  const headingId = `column-${column.id}`;
  const movingNote = moving && movingTo ? movingNoteId(headingId) : undefined;

  return (
    <div
      ref={setNodeRef}
      className={`flex w-72 shrink-0 snap-start 3xl:w-88 flex-col gap-2 rounded-xl border p-2 ${isOver ? "border-accent bg-accent-soft" : "border-transparent bg-surface-sunken"}`}
    >
      <ColumnHeader
        column={column}
        nameId={headingId}
        count={query.data ? (columnTotal(query.data) ?? items.length) : undefined}
        filtered={q.trim() !== ""}
        onAdd={canEdit && !moving ? onAdd : undefined}
        movingTo={moving ? (movingTo?.name ?? "") : undefined}
      />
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
          <ul
            aria-labelledby={headingId}
            aria-describedby={movingNote}
            className="flex min-h-12 flex-col gap-2"
          >
            {items.map((task) => (
              <SortableCard
                key={task.id}
                task={task}
                canEdit={canEdit}
                onMoveTo={onMoveTo}
                onArchive={onArchive}
              />
            ))}
          </ul>
          {items.length === 0 ? (
            <p className="px-1 text-sm text-muted">
              {q.trim() ? t("search.filter.none") : t("board.emptyColumn")}
            </p>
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
    </div>
  );
}

function SortableCard({
  task,
  canEdit,
  onMoveTo,
  onArchive,
}: {
  task: Task;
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
  } = useSortable({ id: task.id, disabled: !canEdit || isPendingTask(task) });
  // A card still being saved can't be moved or acted on yet.
  const editable = canEdit && !isPendingTask(task);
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
      {...(editable ? pointer : {})}
    >
      <TaskCard
        task={task}
        handle={
          editable ? (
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
          editable ? (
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
