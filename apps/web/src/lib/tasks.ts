/** Tasks (feature 003 contracts/http-api.md "Tasks"). */
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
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
  column: (workspaceId: string, key: string, columnId: string) =>
    ["tasks", workspaceId, key.toUpperCase(), "column", columnId] as const,
  one: (workspaceId: string, ref: string) => ["task", workspaceId, ref.toUpperCase()] as const,
};

export const columnTasksQuery = (workspaceId: string, key: string, columnId: string) =>
  infiniteQueryOptions({
    queryKey: taskKeys.column(workspaceId, key, columnId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: TaskPage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<TaskPage>(
        api.api.workspaces[":id"].projects[":key"].columns[":columnId"].tasks.$get({
          param: { id: workspaceId, key, columnId },
          query: pageParam ? { cursor: pageParam } : {},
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

export function createTask(
  workspaceId: string,
  key: string,
  body: {
    title: string;
    columnId?: string;
    parent?: string;
    before?: string | null;
    after?: string | null;
  },
) {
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
