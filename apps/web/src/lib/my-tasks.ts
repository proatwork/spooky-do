/** My tasks (feature 006 User Story 5, contracts/http-api.md `GET /workspaces/{id}/my-tasks`). */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type Endpoint = (typeof api.api.workspaces)[":id"]["my-tasks"];
export type MyTask = InferResponseType<Endpoint["$get"], 200>["items"][number];

export const myTasksKeys = {
  all: ["my-tasks"] as const,
  workspace: (workspaceId: string) => ["my-tasks", workspaceId] as const,
};

export const myTasksQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: myTasksKeys.workspace(workspaceId),
    queryFn: () =>
      unwrap<{ items: MyTask[] }>(
        api.api.workspaces[":id"]["my-tasks"].$get({ param: { id: workspaceId } }),
      ).then((r) => r.items),
  });

export interface MyTasksGroup {
  project: MyTask["project"];
  items: MyTask[];
}

/** Groups by project, keeping the server's order inside each (FR-026); projects by name. */
export function groupByProject(items: readonly MyTask[], language: string): MyTasksGroup[] {
  const groups = new Map<string, MyTasksGroup>();
  for (const item of items) {
    const g = groups.get(item.project.key);
    if (g) g.items.push(item);
    else groups.set(item.project.key, { project: item.project, items: [item] });
  }
  return [...groups.values()].sort((a, b) =>
    a.project.name.localeCompare(b.project.name, language),
  );
}

/** Whether a due date (YYYY-MM-DD) is before `today` (YYYY-MM-DD, the person's own day). */
export function isOverdue(dueDate: string | null, today: string): boolean {
  return dueDate !== null && dueDate < today;
}

/** Today as YYYY-MM-DD in the person's time zone. */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
