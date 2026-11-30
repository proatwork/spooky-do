/**
 * Workflow templates (feature 009 contracts/http-api.md "Workspace templates and settings",
 * "Company templates"). The same reads and writes run through a workspace's routes or Admin's;
 * a `WorkflowView` says which.
 *
 * Every template write carries the template's `version`. Writes to one template go out one after
 * another and each reads the version from the cache when it's sent, so quick edits (a rename on
 * blur, then a reorder) never collide with each other. A stale version answers `TEMPLATE_CHANGED`
 * with the current template, which replaces the cached copy (spec Edge Cases: two people edit one
 * template at once).
 */
import type { StatusCategory } from "@ppm/shared";
import { type QueryClient, queryOptions, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { ApiError, api, unwrap } from "./api";

type WorkspaceTemplates = (typeof api.api.workspaces)[":id"]["templates"];
export type TemplateList = InferResponseType<WorkspaceTemplates["$get"], 200>;
export type Template = TemplateList["templates"][number];
export type TemplateColumn = Template["columns"][number];
export type WorkflowSettings = TemplateList["settings"];
export type ColumnUsage = InferResponseType<
  WorkspaceTemplates[":tid"]["columns"][":cid"]["usage"]["$get"],
  200
>;

/** Who's looking: a workspace's people, or Admin's deployment admins. */
export type WorkflowView = { kind: "workspace"; workspaceId: string } | { kind: "company" };

const viewKey = (view: WorkflowView) =>
  view.kind === "company" ? "company" : `workspace:${view.workspaceId}`;

export const workflowKeys = {
  all: ["workflows"] as const,
  view: (view: WorkflowView) => ["workflows", viewKey(view)] as const,
  list: (view: WorkflowView) => ["workflows", viewKey(view), "list"] as const,
  one: (view: WorkflowView, templateId: string) =>
    ["workflows", viewKey(view), "one", templateId] as const,
};

/** The view's templates (its own, then the company's, each by name) and its settings. */
export const templatesQuery = (view: WorkflowView) =>
  queryOptions({
    queryKey: workflowKeys.list(view),
    queryFn: () =>
      unwrap<TemplateList>(
        view.kind === "company"
          ? // The company routes take no path parameters; the shared route factory still types one.
            api.api.admin.templates.$get({ param: {} })
          : api.api.workspaces[":id"].templates.$get({ param: { id: view.workspaceId } }),
      ),
  });

export const templateQuery = (view: WorkflowView, templateId: string) =>
  queryOptions({
    queryKey: workflowKeys.one(view, templateId),
    queryFn: () =>
      unwrap<{ template: Template }>(
        view.kind === "company"
          ? api.api.admin.templates[":tid"].$get({ param: { tid: templateId } })
          : api.api.workspaces[":id"].templates[":tid"].$get({
              param: { id: view.workspaceId, tid: templateId },
            }),
      ).then((r) => r.template),
  });

/** Puts a template the server returned into the editor's copy and the list's. */
export function storeTemplate(queryClient: QueryClient, view: WorkflowView, template: Template) {
  queryClient.setQueryData(workflowKeys.one(view, template.id), template);
  queryClient.setQueryData<TemplateList>(workflowKeys.list(view), (old) =>
    old
      ? { ...old, templates: old.templates.map((t) => (t.id === template.id ? template : t)) }
      : old,
  );
}

/** Someone else saved first: the cached template was replaced with theirs. */
export function isTemplateChanged(error: unknown): boolean {
  return error instanceof ApiError && error.code === "TEMPLATE_CHANGED";
}

function isTemplate(value: unknown): value is Template {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Template).id === "string" &&
    typeof (value as Template).version === "number" &&
    Array.isArray((value as Template).columns)
  );
}

/** The last write queued for each template, so the next one waits for it. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Runs one versioned write of a template after the ones before it. `send` gets the version to
 * send; the template it answers is stored. On `TEMPLATE_CHANGED`, the current template from the
 * error replaces the cached one before the error is passed on.
 */
export function writeTemplate(
  queryClient: QueryClient,
  view: WorkflowView,
  templateId: string,
  send: (version: number) => Promise<Response>,
): Promise<Template> {
  const key = `${viewKey(view)}:${templateId}`;
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      // A refetch started before this write would land after it with an older version.
      await queryClient.cancelQueries({ queryKey: workflowKeys.one(view, templateId) });
      const cached = queryClient.getQueryData<Template>(workflowKeys.one(view, templateId));
      if (!cached) throw new Error("template not loaded");
      try {
        const { template } = await unwrap<{ template: Template }>(send(cached.version));
        storeTemplate(queryClient, view, template);
        return template;
      } catch (error) {
        const current = error instanceof ApiError ? error.details.template : undefined;
        if (isTemplateChanged(error) && isTemplate(current)) {
          storeTemplate(queryClient, view, current);
        }
        throw error;
      }
    });
  queues.set(key, next);
  // Forget the queue once it's idle; the caller still gets `next`'s own result.
  void next
    .catch(() => undefined)
    .then(() => {
      if (queues.get(key) === next) queues.delete(key);
    });
  return next;
}

export type ColumnPatch = {
  name?: string;
  category?: StatusCategory;
  color?: TemplateColumn["color"];
  icon?: TemplateColumn["icon"];
  /** The column it goes after; `null` puts it first. */
  after?: string | null;
};
export type NewColumn = { name: string; category: StatusCategory };

/** The typed calls behind each write, per view. */
export const templateCalls = {
  rename: (view: WorkflowView, tid: string, name: string, version: number) =>
    view.kind === "company"
      ? api.api.admin.templates[":tid"].$patch({ param: { tid }, json: { name, version } })
      : api.api.workspaces[":id"].templates[":tid"].$patch({
          param: { id: view.workspaceId, tid },
          json: { name, version },
        }),
  addColumn: (view: WorkflowView, tid: string, column: NewColumn, version: number) =>
    view.kind === "company"
      ? api.api.admin.templates[":tid"].columns.$post({
          param: { tid },
          json: { ...column, version },
        })
      : api.api.workspaces[":id"].templates[":tid"].columns.$post({
          param: { id: view.workspaceId, tid },
          json: { ...column, version },
        }),
  updateColumn: (
    view: WorkflowView,
    tid: string,
    cid: string,
    patch: ColumnPatch,
    version: number,
  ) =>
    view.kind === "company"
      ? api.api.admin.templates[":tid"].columns[":cid"].$patch({
          param: { tid, cid },
          json: { ...patch, version },
        })
      : api.api.workspaces[":id"].templates[":tid"].columns[":cid"].$patch({
          param: { id: view.workspaceId, tid, cid },
          json: { ...patch, version },
        }),
  removeColumn: (
    view: WorkflowView,
    tid: string,
    cid: string,
    targetColumnId: string | undefined,
    version: number,
  ) => {
    const json = targetColumnId ? { targetColumnId, version } : { version };
    return view.kind === "company"
      ? api.api.admin.templates[":tid"].columns[":cid"].$delete({ param: { tid, cid }, json })
      : api.api.workspaces[":id"].templates[":tid"].columns[":cid"].$delete({
          param: { id: view.workspaceId, tid, cid },
          json,
        });
  },
};

/** A new template, copied from one the view can see (spec FR-010). */
export function createTemplate(view: WorkflowView, body: { name: string; fromTemplateId: string }) {
  return unwrap<{ template: Template }>(
    view.kind === "company"
      ? api.api.admin.templates.$post({ param: {}, json: body })
      : api.api.workspaces[":id"].templates.$post({
          param: { id: view.workspaceId },
          json: body,
        }),
  ).then((r) => r.template);
}

/** Creates a template and refreshes the view's list; resolves to the new template. */
export function useCreateTemplate(view: WorkflowView) {
  const queryClient = useQueryClient();
  return async (body: { name: string; fromTemplateId: string }) => {
    const template = await createTemplate(view, body);
    queryClient.setQueryData(workflowKeys.one(view, template.id), template);
    await queryClient.invalidateQueries({ queryKey: workflowKeys.list(view) });
    return template;
  };
}

/** Refused with `TEMPLATE_IN_USE` while projects use it or it's a default (spec FR-016). */
export function deleteTemplate(view: WorkflowView, tid: string) {
  return unwrap<void>(
    view.kind === "company"
      ? api.api.admin.templates[":tid"].$delete({ param: { tid } })
      : api.api.workspaces[":id"].templates[":tid"].$delete({
          param: { id: view.workspaceId, tid },
        }),
  );
}

/** What a column change would touch: its tasks and projects, and whether done-ness flips. */
export function columnUsage(
  view: WorkflowView,
  tid: string,
  cid: string,
  category?: StatusCategory,
) {
  const query = category ? { category } : {};
  return unwrap<ColumnUsage>(
    view.kind === "company"
      ? api.api.admin.templates[":tid"].columns[":cid"].usage.$get({ param: { tid, cid }, query })
      : api.api.workspaces[":id"].templates[":tid"].columns[":cid"].usage.$get({
          param: { id: view.workspaceId, tid, cid },
          query,
        }),
  );
}

/** A workspace's default (`null`: the company default) and the detach lock (FR-009, FR-022). */
export function setWorkspaceWorkflow(
  workspaceId: string,
  body: { defaultTemplateId?: string | null; allowDetach?: boolean },
) {
  return unwrap<{ settings: WorkflowSettings }>(
    api.api.workspaces[":id"]["workflow-settings"].$put({ param: { id: workspaceId }, json: body }),
  ).then((r) => r.settings);
}

/** The company default (spec FR-009, FR-017). */
export function setCompanyDefault(defaultTemplateId: string) {
  return unwrap<{ defaultTemplateId: string }>(
    api.api.admin["workflow-settings"].$put({ json: { defaultTemplateId } }),
  );
}

/** The projects named by a workspace's `TEMPLATE_IN_USE`; company refusals carry counts only. */
export function inUseDetails(error: ApiError): {
  projects: { key: string; name: string }[];
  projectCount: number;
  workspaces: number | undefined;
  isDefault: boolean;
} {
  const d = error.details as {
    projects?: unknown;
    workspaces?: unknown;
    isDefault?: unknown;
  };
  const list = Array.isArray(d.projects) ? (d.projects as { key: string; name: string }[]) : [];
  return {
    projects: list,
    projectCount: typeof d.projects === "number" ? d.projects : list.length,
    workspaces: typeof d.workspaces === "number" ? d.workspaces : undefined,
    isDefault: d.isDefault === true,
  };
}
