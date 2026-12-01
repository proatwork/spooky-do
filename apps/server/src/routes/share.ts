/**
 * Public links (feature 014 contracts "Public (no session)", research R6): read-only, allowlisted
 * views of one project for anyone with its link. No session is read. `index.ts` adds the rate
 * limit and the `no-store`, `noindex` and `no-referrer` headers for every `/api/share/*` answer.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  COLOR_PRESETS,
  COLUMN_ICONS,
  PRIORITIES,
  parseTaskRef,
  STATUS_CATEGORIES,
} from "@ppm/shared";
import type { AppEnv } from "../http/context";
import { errorResponses, jsonContent } from "../http/schemas";
import { publicColumnPage, publicProject, publicTask } from "../repositories/share";

/** A token is 43 characters; anything far longer can't be one. */
const MAX_TOKEN_LENGTH = 100;
const token = z.string().min(1).max(MAX_TOKEN_LENGTH);

const PublicProjectSchema = z
  .object({ key: z.string(), name: z.string(), description: z.string().nullable() })
  .openapi("PublicProject");

const PublicColumnSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    category: z.enum(STATUS_CATEGORIES),
    color: z.enum(COLOR_PRESETS),
    icon: z.enum(COLUMN_ICONS),
    taskCount: z.number(),
  })
  .openapi("PublicColumn");

const PublicTaskSchema = z
  .object({
    ref: z.string(),
    number: z.number(),
    title: z.string(),
    columnId: z.string(),
    statusCategory: z.enum(STATUS_CATEGORIES),
    priority: z.enum(PRIORITIES),
    dueDate: z.string().nullable(),
    progress: z.object({ done: z.number(), total: z.number() }),
    labels: z.array(z.object({ name: z.string(), color: z.enum(COLOR_PRESETS) })),
  })
  .openapi("PublicTask");

const PublicTaskDetailSchema = PublicTaskSchema.extend({
  description: z.string(),
  parent: z.object({ ref: z.string(), title: z.string() }).nullable(),
  subtasks: z.array(PublicTaskSchema),
  moreSubtasks: z.number(),
}).openapi("PublicTaskDetail");

const projectRoute = createRoute({
  method: "get",
  path: "/api/share/{token}",
  request: { params: z.object({ token }) },
  responses: {
    200: jsonContent(
      z.object({
        appName: z.string(),
        project: PublicProjectSchema,
        columns: z.array(PublicColumnSchema),
      }),
    ),
    ...errorResponses(404, 429),
  },
});

const columnRoute = createRoute({
  method: "get",
  path: "/api/share/{token}/columns/{columnId}/tasks",
  request: {
    params: z.object({ token, columnId: z.string() }),
    query: z.object({ cursor: z.string().optional() }),
  },
  responses: {
    200: jsonContent(
      z.object({
        items: z.array(PublicTaskSchema),
        nextCursor: z.string().nullable(),
        total: z.number().optional(),
      }),
    ),
    ...errorResponses(404, 429),
  },
});

const taskRoute = createRoute({
  method: "get",
  path: "/api/share/{token}/tasks/{ref}",
  request: { params: z.object({ token, ref: z.string() }) },
  responses: {
    200: jsonContent(z.object({ task: PublicTaskDetailSchema })),
    ...errorResponses(404, 429),
  },
});

/** An unparsable number can't be a task of the project; it is looked up as none. */
const NO_TASK = { key: "", number: 0 };

export const shareRoutes = new OpenAPIHono<AppEnv>()
  .openapi(projectRoute, async (c) => {
    const view = await publicProject(c.env.DB, c.req.valid("param").token);
    return c.json({ appName: c.var.config.appName, ...view }, 200);
  })
  .openapi(columnRoute, async (c) => {
    const { token: t, columnId } = c.req.valid("param");
    return c.json(await publicColumnPage(c.env.DB, t, columnId, c.req.valid("query").cursor), 200);
  })
  .openapi(taskRoute, async (c) => {
    const { token: t, ref } = c.req.valid("param");
    return c.json({ task: await publicTask(c.env.DB, t, parseTaskRef(ref) ?? NO_TASK) }, 200);
  });
