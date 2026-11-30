/** Tasks (feature 003 contracts/http-api.md "Tasks"). */
import {
  hashKey,
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  type QueryKey,
  queryOptions,
} from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type TaskEndpoint = (typeof api.api.workspaces)[":id"]["tasks"][":ref"];
type ColumnEndpoint =
  (typeof api.api.workspaces)[":id"]["projects"][":key"]["columns"][":columnId"]["tasks"];
export type TaskDetail = InferResponseType<TaskEndpoint["$get"], 200>;
export type Task = TaskDetail["task"];
export type TaskPage = InferResponseType<ColumnEndpoint["$get"], 200>;

export const taskKeys = {
  project: (workspaceId: string, key: string) => ["tasks", workspaceId, key.toUpperCase()] as const,
  column: (workspaceId: string, key: string, columnId: string, q = "") =>
    ["tasks", workspaceId, key.toUpperCase(), "column", columnId, ...(q ? [q] : [])] as const,
  one: (workspaceId: string, ref: string) => ["task", workspaceId, ref.toUpperCase()] as const,
};

/** A column's pages; with `q`, only the tasks matching the board's filter (feature 010 R8). */
export const columnTasksQuery = (workspaceId: string, key: string, columnId: string, q = "") =>
  infiniteQueryOptions({
    queryKey: taskKeys.column(workspaceId, key, columnId, q.trim()),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: TaskPage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<TaskPage>(
        api.api.workspaces[":id"].projects[":key"].columns[":columnId"].tasks.$get({
          param: { id: workspaceId, key, columnId },
          query: {
            ...(pageParam ? { cursor: pageParam } : {}),
            ...(q.trim()
              ? { q: q.trim(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }
              : {}),
          },
        }),
      ),
  });

export const taskQuery = (workspaceId: string, ref: string) =>
  queryOptions({
    queryKey: taskKeys.one(workspaceId, ref),
    queryFn: () =>
      unwrap<TaskDetail>(
        api.api.workspaces[":id"].tasks[":ref"].$get({ param: { id: workspaceId, ref } }),
      ),
  });

/** Feature 005 research R6: a task can be created with its properties, at the top of a column. */
export interface NewTaskBody {
  title: string;
  columnId?: string;
  parent?: string;
  before?: string | null;
  after?: string | null;
  description?: string;
  priority?: Task["priority"];
  dueDate?: string | null;
  assigneeIds?: string[];
  position?: "top" | "bottom";
}

export function createTask(workspaceId: string, key: string, body: NewTaskBody) {
  return unwrap<{ task: Task }>(
    api.api.workspaces[":id"].projects[":key"].tasks.$post({
      param: { id: workspaceId, key },
      json: body,
    }),
  );
}

export function moveTask(
  workspaceId: string,
  ref: string,
  body: { columnId: string; before?: string | null; after?: string | null },
) {
  return unwrap<{ task: Task }>(
    api.api.workspaces[":id"].tasks[":ref"].move.$post({
      param: { id: workspaceId, ref },
      json: body,
    }),
  );
}

export type TaskPatch = {
  title?: string;
  description?: string;
  priority?: Task["priority"];
  dueDate?: string | null;
};

export function patchTask(workspaceId: string, ref: string, body: TaskPatch) {
  return unwrap<{ task: Task }>(
    api.api.workspaces[":id"].tasks[":ref"].$patch({ param: { id: workspaceId, ref }, json: body }),
  );
}

export function setAssignees(workspaceId: string, ref: string, userIds: string[]) {
  return unwrap<{ task: Task }>(
    api.api.workspaces[":id"].tasks[":ref"].assignees.$put({
      param: { id: workspaceId, ref },
      json: { userIds },
    }),
  );
}

/** Every task loaded in a column, in board order. */
/**
 * A column's loaded tasks, in order. A task added or moved to the end of a partly loaded column
 * is cached at the end of the loaded cards and arrives again with a later page: keep the first.
 */
export function columnItems(data: InfiniteData<TaskPage> | undefined): Task[] {
  const seen = new Set<string>();
  return (data?.pages.flatMap((p) => p.items) ?? []).filter((task) => {
    if (seen.has(task.id)) return false;
    seen.add(task.id);
    return true;
  });
}

/** Puts a flat list back into a paged cache as its first page, keeping the cursors. */
export function withItems(old: InfiniteData<TaskPage>, items: Task[]): InfiniteData<TaskPage> {
  return { ...old, pages: old.pages.map((p, i) => ({ ...p, items: i === 0 ? items : [] })) };
}

/** Replaces a task wherever it's cached: its own query and any loaded column page. */
export function cacheTask(queryClient: QueryClient, workspaceId: string, key: string, task: Task) {
  queryClient.setQueryData<TaskDetail>(taskKeys.one(workspaceId, task.ref), (old) =>
    old ? { ...old, task: { ...old.task, ...task } } : old,
  );
  for (const [queryKey] of queryClient.getQueriesData<InfiniteData<TaskPage>>({
    queryKey: taskKeys.project(workspaceId, key),
  })) {
    queryClient.setQueryData<InfiniteData<TaskPage>>(queryKey, (old) =>
      old
        ? {
            ...old,
            pages: old.pages.map((p) => ({
              ...p,
              items: p.items.map((i) =>
                i.id === task.id ? { ...i, ...task, description: undefined } : i,
              ),
            })),
          }
        : old,
    );
  }
}

export type ListSort = "number" | "title" | "status" | "priority" | "dueDate";

export const childrenQuery = (
  workspaceId: string,
  key: string,
  parent: string | "root",
  sort: ListSort = "number",
  order: "asc" | "desc" = "asc",
) =>
  infiniteQueryOptions({
    queryKey: [
      ...taskKeys.project(workspaceId, key),
      "children",
      parent.toUpperCase(),
      sort,
      order,
    ] as const,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: TaskPage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<TaskPage>(
        api.api.workspaces[":id"].projects[":key"].tasks.$get({
          param: { id: workspaceId, key },
          query: { parent, sort, order, ...(pageParam ? { cursor: pageParam } : {}) },
        }),
      ),
  });

export function reparentTask(workspaceId: string, ref: string, parent: string | null) {
  return unwrap<{ task: Task }>(
    api.api.workspaces[":id"].tasks[":ref"].reparent.$post({
      param: { id: workspaceId, ref },
      json: { parent },
    }),
  );
}

/** Open subtasks at any depth: those not in a done or cancelled column (spec FR-019). */
export const openDescendants = (task: Pick<Task, "progress">) =>
  task.progress.total - task.progress.done;

export function archiveTask(workspaceId: string, ref: string) {
  return unwrap<{ archivedCount: number }>(
    api.api.workspaces[":id"].tasks[":ref"].archive.$post({ param: { id: workspaceId, ref } }),
  );
}

export function restoreTask(workspaceId: string, ref: string) {
  return unwrap<{ restoredCount: number }>(
    api.api.workspaces[":id"].tasks[":ref"].restore.$post({ param: { id: workspaceId, ref } }),
  );
}

type ArchiveEndpoint = (typeof api.api.workspaces)[":id"]["projects"][":key"]["archive"];
export type ArchivePage = InferResponseType<ArchiveEndpoint["$get"], 200>;

export const archiveQuery = (workspaceId: string, key: string) =>
  infiniteQueryOptions({
    queryKey: [...taskKeys.project(workspaceId, key), "archive"] as const,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: ArchivePage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<ArchivePage>(
        api.api.workspaces[":id"].projects[":key"].archive.$get({
          param: { id: workspaceId, key },
          query: pageParam ? { cursor: pageParam } : {},
        }),
      ),
  });

/** A column's live task count, from its first page (feature 005 research R7). */
export const columnTotal = (data: InfiniteData<TaskPage> | undefined): number | undefined =>
  data?.pages[0]?.total;

/** Adjusts a cached column's count after this person's own create, move or archive. */
export function adjustColumnTotal(
  queryClient: QueryClient,
  workspaceId: string,
  key: string,
  columnId: string,
  delta: number,
) {
  queryClient.setQueryData<InfiniteData<TaskPage>>(
    taskKeys.column(workspaceId, key, columnId),
    (old) => {
      const first = old?.pages[0];
      if (!old || !first || first.total === undefined) return old;
      return {
        ...old,
        pages: [{ ...first, total: Math.max(0, first.total + delta) }, ...old.pages.slice(1)],
      };
    },
  );
}

/**
 * Stops the loads in flight for `keys`, so a response that left before an optimistic change can't
 * undo it, and returns a function that loads them again, to call once the save settles: a column
 * whose first page was on its way would otherwise stay on its skeleton, and a change a colleague
 * made would stay off screen. Call it right after the change: a cancelled load goes back to the
 * last data written, the change included (TanStack's optimistic-update pattern).
 *
 * While saves overlap, the loads wait for the last of them: one made as soon as the first settles
 * would answer with the second change not saved yet, and take it off screen.
 */
export function holdLoads(queryClient: QueryClient, keys: readonly QueryKey[]): () => void {
  let state = holds.get(queryClient);
  if (!state) {
    state = { saves: 0, held: new Map() };
    holds.set(queryClient, state);
  }
  const shared = state;
  shared.saves++;
  for (const queryKey of keys) {
    if (queryClient.isFetching({ queryKey, exact: true }) === 0) continue;
    shared.held.set(hashKey(queryKey), queryKey);
    void queryClient.cancelQueries({ queryKey, exact: true });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--shared.saves > 0) return;
    const reload = [...shared.held.values()];
    shared.held.clear();
    for (const queryKey of reload) void queryClient.invalidateQueries({ queryKey, exact: true });
  };
}

/** The saves in flight and the loads they stopped, per query client (see holdLoads). */
const holds = new WeakMap<QueryClient, { saves: number; held: Map<string, QueryKey> }>();

const PENDING_PREFIX = "pending:";
let pendingSeq = 0;

/** A card that's on screen before the server has saved it; it can't be opened or dragged yet. */
export const isPendingTask = (task: Pick<Task, "id">) => task.id.startsWith(PENDING_PREFIX);

/**
 * Creates a task in a column with its properties (research R6, R10): the card shows at the top of
 * the cached column at once (FR-016), is replaced by the saved task, and is taken out again if the
 * save fails, which rejects with the error.
 */
export async function createTaskAtTop(
  queryClient: QueryClient,
  workspaceId: string,
  key: string,
  body: NewTaskBody & { columnId: string },
  shown: Pick<Task, "statusCategory" | "assignees">,
): Promise<Task> {
  const columnKey = taskKeys.column(workspaceId, key, body.columnId);
  const now = Date.now();
  const pending: Task = {
    id: `${PENDING_PREFIX}${++pendingSeq}`,
    ref: "",
    number: 0,
    projectId: "",
    title: body.title,
    columnId: body.columnId,
    statusCategory: shown.statusCategory,
    rank: "",
    priority: body.priority ?? "none",
    dueDate: body.dueDate ?? null,
    parentId: null,
    depth: 1,
    ancestors: [],
    progress: { done: 0, total: 0 },
    assignees: shown.assignees,
    commentCount: 0,
    createdBy: "",
    createdAt: now,
    updatedBy: "",
    updatedAt: now,
    archivedAt: null,
    archivedBy: null,
    labelIds: [],
  } as Task;
  const replace = (from: Task, to: Task | null) =>
    queryClient.setQueryData<InfiniteData<TaskPage>>(columnKey, (old) =>
      old
        ? withItems(
            old,
            columnItems(old).flatMap((t) => (t.id === from.id ? (to ? [to] : []) : [t])),
          )
        : old,
    );
  queryClient.setQueryData<InfiniteData<TaskPage>>(columnKey, (old) =>
    old ? withItems(old, [pending, ...columnItems(old)]) : old,
  );
  adjustColumnTotal(queryClient, workspaceId, key, body.columnId, 1);
  // A refetch already on its way would land after the write with the column as it was before,
  // taking the new card (and its count) with it.
  const reload = holdLoads(queryClient, [columnKey]);
  /** Whether the pending card is still cached: a refetch meanwhile replaces the whole column. */
  const stillPending = () =>
    columnItems(queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey)).some(
      (t) => t.id === pending.id,
    );
  try {
    const { task } = await createTask(workspaceId, key, { ...body, position: "top" });
    if (stillPending()) {
      replace(pending, task);
    } else {
      // The refetch came back without the new task: put it on top, and count it.
      const items = columnItems(queryClient.getQueryData<InfiniteData<TaskPage>>(columnKey));
      if (!items.some((t) => t.id === task.id)) {
        queryClient.setQueryData<InfiniteData<TaskPage>>(columnKey, (old) =>
          old ? withItems(old, [task, ...columnItems(old)]) : old,
        );
        adjustColumnTotal(queryClient, workspaceId, key, body.columnId, 1);
      }
    }
    return task;
  } catch (e) {
    if (stillPending()) {
      replace(pending, null);
      adjustColumnTotal(queryClient, workspaceId, key, body.columnId, -1);
    }
    throw e;
  } finally {
    reload();
  }
}
