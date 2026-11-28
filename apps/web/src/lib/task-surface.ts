/**
 * What both task surfaces need (feature 005 research R5): the task and its project, who may change
 * them, and whether the task can't be found. The full page and the drawer call this one hook, so
 * the drawer behaves exactly as the task page did in features 003 and 004.
 */
import { parseTaskRef } from "@ppm/shared";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";
import { useProjectAccess } from "./me";
import { projectQuery } from "./projects";
import { type Task, type TaskDetail, type TaskPage, taskKeys, taskQuery } from "./tasks";

const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

/**
 * The task as a loaded card or list row has it, so the drawer can show its title and chips at once
 * while the rest loads (spec SC-004). Page items have no description.
 */
export function cachedTask(
  queryClient: QueryClient,
  workspaceId: string,
  projectKey: string,
  ref: string,
): Task | undefined {
  const wanted = ref.toUpperCase();
  for (const [, data] of queryClient.getQueriesData<{ pages?: TaskPage[] }>({
    queryKey: taskKeys.project(workspaceId, projectKey),
  })) {
    for (const page of data?.pages ?? []) {
      const found = page.items?.find((item) => item.ref === wanted);
      if (found) return found;
    }
  }
  return undefined;
}

export function useTaskSurface(
  workspaceId: string,
  ref: string,
  {
    projectKey,
    active = true,
  }: {
    /** The drawer's project: a task from another project counts as not found (research R4). */
    projectKey?: string;
    /** False while the drawer slides out: the last data stays, nothing refetches. */
    active?: boolean;
  } = {},
) {
  const queryClient = useQueryClient();
  const key = parseTaskRef(ref)?.key ?? "";
  const foreign = projectKey !== undefined && key !== "" && key !== projectKey.toUpperCase();
  const enabled = key !== "" && !foreign && active;
  const project = useQuery({ ...projectQuery(workspaceId, key), enabled });
  const task = useQuery({
    ...taskQuery(workspaceId, ref),
    enabled,
    placeholderData: (): TaskDetail | undefined => {
      const cached = key ? cachedTask(queryClient, workspaceId, key, ref) : undefined;
      return cached
        ? {
            task: cached,
            projectArchived: project.data?.project.archivedAt != null,
            // Unknown until the task itself loads; the Follow button waits for it.
            following: false,
          }
        : undefined;
    },
  });
  const access = useProjectAccess(workspaceId);

  const notFound = key === "" || foreign || isNotFound(task.error) || isNotFound(project.error);
  const failed = !notFound && ((task.isError && !task.data) || (project.isError && !project.data));

  return {
    key,
    task,
    project,
    ...access,
    notFound,
    failed,
    /** The cached card stands in until the task itself arrives. */
    placeholder: task.isPlaceholderData,
    retry: () => {
      void task.refetch();
      void project.refetch();
    },
    retrying: task.isFetching || project.isFetching,
  };
}
