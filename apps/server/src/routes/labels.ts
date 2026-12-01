/** Labels (feature 009 contracts/http-api.md "Labels"). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { COLOR_PRESETS, labelInputSchema, labelPatchSchema } from "@ppm/shared";
import type { AppEnv } from "../http/context";
import { requireRef, TaskSchema, taskParams } from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { publishToProject } from "../live/publish";
import { workspaceAccess } from "../permissions/workspace-access";
import {
  attachLabel,
  createLabel,
  deleteLabel,
  detachLabel,
  listLabels,
  updateLabel,
} from "../repositories/labels";
import type { Task } from "../repositories/tasks";
import { requestVia } from "./via";

export const LabelSchema = z
  .object({ id: z.string(), name: z.string(), color: z.enum(COLOR_PRESETS) })
  .openapi("Label");

const workspaceParams = z.object({ id: z.string() });
const labelParams = z.object({ id: z.string(), labelId: z.string() });
const taskLabelParams = taskParams.extend({ labelId: z.string() });

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/labels",
  description:
    "List a workspace's labels with their IDs and colors. Use the IDs with add_label_to_task and remove_label_from_task.",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: workspaceParams },
  responses: {
    200: jsonContent(z.object({ labels: z.array(LabelSchema.extend({ taskCount: z.number() })) })),
    ...errorResponses(401, 404),
  },
});

const createLabelRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/labels",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: workspaceParams,
    body: { content: { "application/json": { schema: labelInputSchema } }, required: true },
  },
  responses: {
    201: jsonContent(z.object({ label: LabelSchema }), "Created"),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const updateLabelRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/labels/{labelId}",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: labelParams,
    body: { content: { "application/json": { schema: labelPatchSchema } }, required: true },
  },
  responses: {
    200: jsonContent(z.object({ label: LabelSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const deleteLabelRoute = createRoute({
  method: "delete",
  path: "/api/workspaces/{id}/labels/{labelId}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: labelParams },
  responses: {
    200: jsonContent(z.object({ removedFrom: z.number() })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const TASK_LABEL_DESCRIPTIONS = {
  put: "Put a label on a task (labelId from list_labels).",
  delete: "Take a label off a task.",
} as const;

const taskLabelRoute = (method: "put" | "delete") =>
  createRoute({
    method,
    path: "/api/workspaces/{id}/tasks/{ref}/labels/{labelId}",
    description: TASK_LABEL_DESCRIPTIONS[method],
    middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
    request: { params: taskLabelParams },
    responses: {
      200: jsonContent(z.object({ task: TaskSchema })),
      ...errorResponses(401, 403, 404, 409),
    },
  });

/** Open boards refetch the task when its labels change (contracts "Labels"). */
function announce(c: Parameters<typeof publishToProject>[0], task: Task, changed: boolean) {
  if (!changed) return;
  publishToProject(c, {
    type: "TASK_UPDATED",
    projectId: task.projectId,
    projectKey: task.ref.split("-")[0] as string,
    ref: task.ref,
  });
}

export const labelRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    return c.json({ labels: await listLabels(c.env.DB, c.var.scope) }, 200);
  })
  .openapi(createLabelRoute, async (c) => {
    const label = await createLabel(c.env.DB, c.var.scope, c.req.valid("json"));
    return c.json({ label }, 201);
  })
  .openapi(updateLabelRoute, async (c) => {
    const label = await updateLabel(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").labelId,
      c.req.valid("json"),
    );
    return c.json({ label }, 200);
  })
  .openapi(deleteLabelRoute, async (c) => {
    const result = await deleteLabel(c.env.DB, c.var.scope, c.req.valid("param").labelId);
    return c.json(result, 200);
  })
  .openapi(taskLabelRoute("put"), async (c) => {
    const { ref, labelId } = c.req.valid("param");
    const { task, changed } = await attachLabel(
      c.env.DB,
      c.var.scope,
      requireRef(ref),
      labelId,
      requestVia(c),
    );
    announce(c, task, changed);
    return c.json({ task }, 200);
  })
  .openapi(taskLabelRoute("delete"), async (c) => {
    const { ref, labelId } = c.req.valid("param");
    const { task, changed } = await detachLabel(
      c.env.DB,
      c.var.scope,
      requireRef(ref),
      labelId,
      requestVia(c),
    );
    announce(c, task, changed);
    return c.json({ task }, 200);
  });
