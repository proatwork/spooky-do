/** Projects (feature 003 contracts/http-api.md "Projects"). */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type ProjectsEndpoint = (typeof api.api.workspaces)[":id"]["projects"];
export type ProjectListItem = InferResponseType<ProjectsEndpoint["$get"], 200>[number];
export type ProjectWithColumns = InferResponseType<ProjectsEndpoint[":key"]["$get"], 200>;
export type Project = ProjectWithColumns["project"];
export type Column = ProjectWithColumns["columns"][number];

export const projectKeys = {
  all: (workspaceId: string) => ["projects", workspaceId] as const,
  list: (workspaceId: string, archived: boolean) =>
    ["projects", workspaceId, "list", { archived }] as const,
  one: (workspaceId: string, key: string) =>
    ["projects", workspaceId, "one", key.toUpperCase()] as const,
};

export const projectsQuery = (workspaceId: string, archived = false) =>
  queryOptions({
    queryKey: projectKeys.list(workspaceId, archived),
    queryFn: () =>
      unwrap<ProjectListItem[]>(
        api.api.workspaces[":id"].projects.$get({
          param: { id: workspaceId },
          query: { archived: archived ? "true" : "false" },
        }),
      ),
  });

export const projectQuery = (workspaceId: string, key: string) =>
  queryOptions({
    queryKey: projectKeys.one(workspaceId, key),
    queryFn: () =>
      unwrap<ProjectWithColumns>(
        api.api.workspaces[":id"].projects[":key"].$get({ param: { id: workspaceId, key } }),
      ),
  });

export function createProject(
  workspaceId: string,
  body: { name: string; key: string; description?: string },
) {
  return unwrap<ProjectWithColumns>(
    api.api.workspaces[":id"].projects.$post({ param: { id: workspaceId }, json: body }),
  );
}
