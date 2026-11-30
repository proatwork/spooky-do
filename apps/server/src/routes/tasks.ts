/** Tasks (feature 003 contracts/http-api.md "Tasks"). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  dueDateSchema,
  MAX_QUERY_LENGTH,
  PRIORITIES,
  parseQuery,
  prioritySchema,
  STATUS_CATEGORIES,
  taskDescriptionSchema,
  taskRefSchema,
  taskTitleSchema,
} from "@ppm/shared";
import type { AppEnv } from "../http/context";
import {
  ArchivePageSchema,
  numberInProject,
  projectParams,
  requireRef,
  TaskPageSchema,
  TaskSchema,
  taskParams,
} from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { publishToProject } from "../live/publish";
import { workspaceAccess } from "../permissions/workspace-access";
import { clock } from "../ports/clock";
import { setFollowing } from "../repositories/follows";
import { archiveTask, reparentTask, restoreTask } from "../repositories/hierarchy";
import { myTasks } from "../repositories/my-tasks";
import {
  archivePage,
  childrenPage,
  columnPage,
  createTask,
  getTask,
  LIST_SORTS,
  moveTask,
  patchTask,
  setAssignees,
  TASK_POSITIONS,
} from "../repositories/tasks";
import { searchTimeZone } from "./search";
import { requestVia } from "./via";

/** Assignees one task can have (contracts/http-api.md `PUT …/assignees`, feature 005 create). */
const MAX_ASSIGNEES = 50;

const neighbours = {
  before: taskRefSchema.nullable().optional(),
  after: taskRefSchema.nullable().optional(),
};

const createTaskRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/projects/{key}/tasks",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: projectParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            title: taskTitleSchema,
            columnId: z.string().optional(),
            parent: taskRefSchema.optional(),
            ...neighbours,
            // Feature 005 research R6, R10: the new-task dialog's values, in the same write.
            description: taskDescriptionSchema.optional(),
            priority: prioritySchema.optional(),
            dueDate: dueDateSchema.nullable().optional(),
            // The limit counts people, not entries: duplicates are dropped on write.
            assigneeIds: z
              .array(z.string())
              .refine((ids) => new Set(ids).size <= MAX_ASSIGNEES)
              .optional(),
            position: z.enum(TASK_POSITIONS).optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: jsonContent(z.object({ task: TaskSchema }), "Created"),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const moveRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/tasks/{ref}/move",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: {
      content: {
        "application/json": { schema: z.object({ columnId: z.string(), ...neighbours }) },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ task: TaskSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const columnPageRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects/{key}/columns/{columnId}/tasks",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: {
    params: projectParams.extend({ columnId: z.string() }),
    query: z.object({
      cursor: z.string().optional(),
      // Feature 010 research R8: the board's filter, in the search language.
      q: z.string().max(MAX_QUERY_LENGTH).optional(),
      tz: z.string().optional(),
    }),
  },
  responses: { 200: jsonContent(TaskPageSchema), ...errorResponses(401, 404) },
});

const getTaskRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/tasks/{ref}",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: taskParams },
  responses: {
    200: jsonContent(
      z.object({ task: TaskSchema, projectArchived: z.boolean(), following: z.boolean() }),
    ),
    ...errorResponses(401, 404),
  },
});

/** Feature 006 research R13: the caller's open assigned tasks in this workspace. */
const MyTaskSchema = z
  .object({
    id: z.string(),
    ref: z.string(),
    number: z.number(),
    title: z.string(),
    columnId: z.string(),
    priority: z.enum(PRIORITIES),
    dueDate: z.string().nullable(),
    ancestors: z.array(
      z.object({ id: z.string(), ref: z.string(), number: z.number(), title: z.string() }),
    ),
    project: z.object({ key: z.string(), name: z.string() }),
    column: z.object({ name: z.string(), category: z.enum(STATUS_CATEGORIES) }),
  })
  .openapi("MyTask");

const myTasksRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/my-tasks",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: jsonContent(z.object({ items: z.array(MyTaskSchema) })),
    ...errorResponses(401, 404),
  },
});

/** Feature 006: follow or unfollow, for every role that can see the task (research R11). */
const followRoute = (method: "put" | "delete") =>
  createRoute({
    method,
    path: "/api/workspaces/{id}/tasks/{ref}/follow",
    middleware: [requireSession, workspaceAccess("viewer")] as const,
    request: { params: taskParams },
    responses: {
      200: jsonContent(z.object({ following: z.boolean() })),
      ...errorResponses(401, 404),
    },
  });

const patchTaskRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/tasks/{ref}",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            title: taskTitleSchema.optional(),
            description: taskDescriptionSchema.optional(),
            priority: prioritySchema.optional(),
            dueDate: dueDateSchema.nullable().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ task: TaskSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const assigneesRoute = createRoute({
  method: "put",
  path: "/api/workspaces/{id}/tasks/{ref}/assignees",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({ userIds: z.array(z.string()).max(MAX_ASSIGNEES) }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ task: TaskSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects/{key}/tasks",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: {
    params: projectParams,
    query: z.object({
      parent: z.union([z.literal("root"), taskRefSchema]).optional(),
      sort: z.enum(LIST_SORTS).optional(),
      order: z.enum(["asc", "desc"]).optional(),
      cursor: z.string().optional(),
    }),
  },
  responses: { 200: jsonContent(TaskPageSchema), ...errorResponses(401, 404, 422) },
});

const reparentRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/tasks/{ref}/reparent",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: {
      content: {
        "application/json": { schema: z.object({ parent: taskRefSchema.nullable() }) },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ task: TaskSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const taskArchiveRoute = (action: "archive" | "restore") =>
  createRoute({
    method: "post",
    path: `/api/workspaces/{id}/tasks/{ref}/${action}`,
    middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
    request: { params: taskParams },
    responses: {
      200: jsonContent(
        action === "archive"
          ? z.object({ archivedCount: z.number() })
          : z.object({ restoredCount: z.number() }),
      ),
      ...errorResponses(401, 403, 404, 409),
    },
  });

const archiveListRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects/{key}/archive",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: projectParams, query: z.object({ cursor: z.string().optional() }) },
  responses: { 200: jsonContent(ArchivePageSchema), ...errorResponses(401, 404) },
});

export const taskRoutes = new OpenAPIHono<AppEnv>()
  .openapi(createTaskRoute, async (c) => {
    const { key } = c.req.valid("param");
    const body = c.req.valid("json");
    const task = await createTask(
      c.env.DB,
      c.var.scope,
      key,
      {
        title: body.title,
        columnId: body.columnId,
        parentNumber: numberInProject(body.parent, key),
        beforeNumber: numberInProject(body.before, key),
        afterNumber: numberInProject(body.after, key),
        description: body.description,
        priority: body.priority,
        dueDate: body.dueDate,
        assigneeIds: body.assigneeIds,
        position: body.position,
      },
      requestVia(c),
    );
    publishToProject(c, {
      type: "TASK_CREATED",
      projectId: task.projectId,
      projectKey: key.toUpperCase(),
      ref: task.ref,
    });
    return c.json({ task }, 201);
  })
  .openapi(moveRoute, async (c) => {
    const ref = requireRef(c.req.valid("param").ref);
    const body = c.req.valid("json");
    const task = await moveTask(
      c.env.DB,
      c.var.scope,
      ref,
      {
        columnId: body.columnId,
        beforeNumber: numberInProject(body.before, ref.key),
        afterNumber: numberInProject(body.after, ref.key),
      },
      requestVia(c),
    );
    publishToProject(c, {
      type: "TASK_MOVED",
      projectId: task.projectId,
      projectKey: task.ref.split("-")[0] as string,
      ref: task.ref,
    });
    return c.json({ task }, 200);
  })
  .openapi(columnPageRoute, async (c) => {
    const { key, columnId } = c.req.valid("param");
    const { cursor, q, tz } = c.req.valid("query");
    const filter = q?.trim()
      ? {
          query: parseQuery(q),
          timeZone: searchTimeZone(c.var.principal.digest.timeZone, tz),
          now: clock().now(),
        }
      : undefined;
    const page = await columnPage(c.env.DB, c.var.scope, key, columnId, cursor, filter);
    return c.json(page, 200);
  })
  .openapi(getTaskRoute, async (c) => {
    const { projectArchivedAt, following, ...task } = await getTask(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
    );
    return c.json({ task, projectArchived: projectArchivedAt !== null, following }, 200);
  })
  .openapi(myTasksRoute, async (c) => {
    return c.json({ items: await myTasks(c.env.DB, c.var.scope) }, 200);
  })
  .openapi(followRoute("put"), async (c) => {
    const ref = requireRef(c.req.valid("param").ref);
    const following = await setFollowing(c.env.DB, c.var.scope, ref, true, requestVia(c));
    return c.json({ following }, 200);
  })
  .openapi(followRoute("delete"), async (c) => {
    const ref = requireRef(c.req.valid("param").ref);
    const following = await setFollowing(c.env.DB, c.var.scope, ref, false, requestVia(c));
    return c.json({ following }, 200);
  })
  .openapi(patchTaskRoute, async (c) => {
    const task = await patchTask(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      c.req.valid("json"),
      requestVia(c),
    );
    publishToProject(c, {
      type: "TASK_UPDATED",
      projectId: task.projectId,
      projectKey: task.ref.split("-")[0] as string,
      ref: task.ref,
    });
    return c.json({ task }, 200);
  })
  .openapi(assigneesRoute, async (c) => {
    const task = await setAssignees(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      c.req.valid("json").userIds,
      requestVia(c),
    );
    publishToProject(c, {
      type: "TASK_UPDATED",
      projectId: task.projectId,
      projectKey: task.ref.split("-")[0] as string,
      ref: task.ref,
    });
    return c.json({ task }, 200);
  })
  .openapi(listRoute, async (c) => {
    const { key } = c.req.valid("param");
    const q = c.req.valid("query");
    const parent =
      q.parent === undefined || q.parent === "root" ? null : numberInProject(q.parent, key);
    const page = await childrenPage(
      c.env.DB,
      c.var.scope,
      key,
      parent ?? null,
      q.sort ?? "number",
      q.order ?? "asc",
      q.cursor,
    );
    return c.json(page, 200);
  })
  .openapi(reparentRoute, async (c) => {
    const ref = requireRef(c.req.valid("param").ref);
    const { parent } = c.req.valid("json");
    const task = await reparentTask(
      c.env.DB,
      c.var.scope,
      ref,
      parent === null ? null : (numberInProject(parent, ref.key) ?? null),
      requestVia(c),
    );
    publishToProject(c, {
      type: "TASK_REPARENTED",
      projectId: task.projectId,
      projectKey: task.ref.split("-")[0] as string,
      ref: task.ref,
    });
    return c.json({ task }, 200);
  })
  .openapi(taskArchiveRoute("archive"), async (c) => {
    const ref = requireRef(c.req.valid("param").ref);
    const { count, projectId } = await archiveTask(c.env.DB, c.var.scope, ref, requestVia(c));
    if (count > 0) {
      publishToProject(c, {
        type: "TASK_ARCHIVED",
        projectId,
        projectKey: ref.key,
        ref: `${ref.key}-${ref.number}`,
        byName: c.var.principal.name,
      });
    }
    return c.json({ archivedCount: count }, 200);
  })
  .openapi(taskArchiveRoute("restore"), async (c) => {
    const ref = requireRef(c.req.valid("param").ref);
    const { count, projectId } = await restoreTask(c.env.DB, c.var.scope, ref, requestVia(c));
    if (count > 0) {
      publishToProject(c, {
        type: "TASK_RESTORED",
        projectId,
        projectKey: ref.key,
        ref: `${ref.key}-${ref.number}`,
      });
    }
    return c.json({ restoredCount: count }, 200);
  })
  .openapi(archiveListRoute, async (c) => {
    const page = await archivePage(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
      c.req.valid("query").cursor,
    );
    return c.json(page, 200);
  });
