/** Projects (feature 003 contracts/http-api.md "Projects"). */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type ProjectsEndpoint = (typeof api.api.workspaces)[":id"]["projects"];
export type ProjectListItem = InferResponseType<ProjectsEndpoint["$get"], 200>[number];
export type ProjectWithColumns = InferResponseType<ProjectsEndpoint[":key"]["$get"], 200>;
export type Project = ProjectWithColumns["project"];
export type Column = ProjectWithColumns["columns"][number];
/** A column being removed, with the live column its tasks move to (feature 009). */
export type MovingColumn = ProjectWithColumns["movingColumns"][number];
/** The template a project follows; `scope: "project"` when it has its own columns (009). */
export type ProjectTemplate = ProjectWithColumns["template"];
type WorkflowEndpoint = ProjectsEndpoint[":key"]["workflow"];
/** What a switch, link or detach would do: the project's columns with counts, and a mapping. */
export type WorkflowPreview = InferResponseType<WorkflowEndpoint["preview"]["$get"], 200>;
export type WorkflowChange =
  | { action: "detach" }
  | { action: "link"; templateId: string; mapping: Record<string, string> };

export const projectKeys = {
  all: (workspaceId: string) => ["projects", workspaceId] as const,
  list: (workspaceId: string, archived: boolean) =>
    ["projects", workspaceId, "list", { archived }] as const,
  one: (workspaceId: string, key: string) =>
    ["projects", workspaceId, "one", key.toUpperCase()] as const,
  /** No `templateId`: the detach preview. */
  workflowPreview: (workspaceId: string, key: string, templateId: string | undefined) =>
    ["projects", workspaceId, "workflowPreview", key.toUpperCase(), templateId ?? null] as const,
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
  body: { name: string; key: string; description?: string; templateId?: string },
) {
  return unwrap<ProjectWithColumns>(
    api.api.workspaces[":id"].projects.$post({ param: { id: workspaceId }, json: body }),
  );
}

export function patchProject(
  workspaceId: string,
  key: string,
  body: { name?: string; description?: string | null; showSubtasksOnBoard?: boolean },
) {
  return unwrap<{ project: Project }>(
    api.api.workspaces[":id"].projects[":key"].$patch({
      param: { id: workspaceId, key },
      json: body,
    }),
  );
}

/**
 * The view last used for a project, in this browser (feature 003 research R10). Keyed by the
 * project's key, which never changes, so the redirect needs no fetch.
 */
export const VIEW_KEY = (workspaceId: string, key: string) =>
  `ppm.project.${workspaceId}.${key.toUpperCase()}.view`;
export type ProjectView = "board" | "list";

export function rememberedView(workspaceId: string, key: string): ProjectView {
  try {
    return localStorage.getItem(VIEW_KEY(workspaceId, key)) === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

export function rememberView(workspaceId: string, key: string, view: ProjectView) {
  try {
    localStorage.setItem(VIEW_KEY(workspaceId, key), view);
  } catch {
    // Storage can be full or blocked; the board is the default.
  }
}

/** Tasks expanded in the list view, per project, in this browser. */
export const EXPANDED_KEY = (projectId: string) => `ppm.project.${projectId}.expanded`;

export function rememberedExpanded(projectId: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(EXPANDED_KEY(projectId)) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function rememberExpanded(projectId: string, ids: Set<string>) {
  try {
    localStorage.setItem(EXPANDED_KEY(projectId), JSON.stringify([...ids]));
  } catch {
    // Not remembering is harmless.
  }
}

export function setProjectArchived(workspaceId: string, key: string, archived: boolean) {
  const endpoint = api.api.workspaces[":id"].projects[":key"];
  const args = { param: { id: workspaceId, key } };
  return unwrap<{ project: Project; taskCount: number }>(
    archived ? endpoint.archive.$post(args) : endpoint.restore.$post(args),
  );
}

/** Feature 009 FR-021: the default mapping onto `templateId`'s columns (none: detaching). */
export const workflowPreviewQuery = (
  workspaceId: string,
  key: string,
  templateId: string | undefined,
) =>
  queryOptions({
    queryKey: projectKeys.workflowPreview(workspaceId, key, templateId),
    queryFn: () =>
      unwrap<WorkflowPreview>(
        api.api.workspaces[":id"].projects[":key"].workflow.preview.$get({
          param: { id: workspaceId, key },
          query: templateId ? { templateId } : {},
        }),
      ),
    // Counts move as people work; each opening of the dialog asks again.
    staleTime: 0,
  });

/** Detach, switch or link (feature 009 FR-020, FR-022); the tasks follow in the background. */
export function changeProjectWorkflow(workspaceId: string, key: string, body: WorkflowChange) {
  return unwrap<unknown>(
    api.api.workspaces[":id"].projects[":key"].workflow.$post({
      param: { id: workspaceId, key },
      json: body,
    }),
  );
}
