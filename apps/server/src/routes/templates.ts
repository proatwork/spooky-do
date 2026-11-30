/**
 * Workflow templates (feature 009 contracts/http-api.md "Workspace templates and settings",
 * "Company templates"). One set of routes per view: a workspace's, under `/api/workspaces/{id}`,
 * and the company's, under `/api/admin`, both over repositories/templates.ts.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  COLOR_PRESETS,
  COLUMN_ICONS,
  columnInputSchema,
  STATUS_CATEGORIES,
  templateNameSchema,
} from "@ppm/shared";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../http/context";
import { ColumnSchema, MovingColumnSchema } from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { announceTemplate, wakeMoves } from "../jobs/workflow";
import { requireDeploymentAdmin } from "../permissions/deployment-admin";
import { workspaceAccess } from "../permissions/workspace-access";
import {
  addColumn,
  columnUsage,
  createTemplate,
  deleteTemplate,
  getTemplate,
  listTemplates,
  removeColumn,
  renameTemplate,
  setCompanyDefault,
  setWorkspaceWorkflow,
  type Template,
  type TemplateView,
  updateColumn,
} from "../repositories/templates";
import { requestVia } from "./via";

export const TemplateSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    scope: z.enum(["company", "workspace", "project"]),
    version: z.number(),
    columns: z.array(ColumnSchema),
    movingColumns: z.array(MovingColumnSchema),
    isCompanyDefault: z.boolean(),
    isWorkspaceDefault: z.boolean().optional(),
    usage: z.object({ projects: z.number(), workspaces: z.number().optional() }),
  })
  .openapi("Template");

export const WorkflowSettingsSchema = z
  .object({
    defaultTemplateId: z.string(),
    inheritsCompanyDefault: z.boolean(),
    allowDetach: z.boolean(),
  })
  .openapi("WorkflowSettings");

const version = z.number().int().min(1);
const after = z.string().nullable().optional();

const createBody = z.object({ name: templateNameSchema, fromTemplateId: z.string() }).strict();
const renameBody = z.object({ name: templateNameSchema, version }).strict();
const addColumnBody = columnInputSchema.extend({ after, version }).strict();
const patchColumnBody = z
  .object({
    name: columnInputSchema.shape.name.optional(),
    category: z.enum(STATUS_CATEGORIES).optional(),
    color: z.enum(COLOR_PRESETS).optional(),
    icon: z.enum(COLUMN_ICONS).optional(),
    after,
    version,
  })
  .strict();
const removeColumnBody = z.object({ targetColumnId: z.string().optional(), version }).strict();
const usageQuery = z.object({ category: z.enum(STATUS_CATEGORIES).optional() });

const json = <T extends z.ZodType>(schema: T) => ({
  body: { content: { "application/json": { schema } }, required: true },
});

type Guard = MiddlewareHandler<AppEnv>[];

/**
 * A validated part of the request. The routes are built per view by a generic factory, which
 * TypeScript can't follow through zod-openapi's types, so the schema names the result instead.
 */
function valid<T extends z.ZodType>(
  c: { req: unknown },
  target: "json" | "query" | "param",
  _schema: T,
): z.infer<T> {
  return (c.req as { valid: (t: string) => unknown }).valid(target) as z.infer<T>;
}

/**
 * The routes of one view. `base` is the path before `/templates`; `read` and `write` are the
 * middleware for reading and changing; `viewOf` builds the view after the access check.
 */
function templateRoutes<B extends string, P extends z.ZodObject>(opts: {
  base: B;
  params: P;
  read: Guard;
  write: Guard;
  viewOf: (c: Parameters<MiddlewareHandler<AppEnv>>[0]) => TemplateView;
}) {
  const p = <S extends string>(suffix: S) =>
    `${opts.base}/templates${suffix}` as `${B}/templates${S}`;
  const tid = opts.params.extend({ tid: z.string() });
  const cid = tid.extend({ cid: z.string() });

  const listRoute = createRoute({
    method: "get",
    path: p(""),
    middleware: opts.read,
    request: { params: opts.params },
    responses: {
      200: jsonContent(
        z.object({ templates: z.array(TemplateSchema), settings: WorkflowSettingsSchema }),
      ),
      ...errorResponses(401, 403, 404),
    },
  });
  const createTemplateRoute = createRoute({
    method: "post",
    path: p(""),
    middleware: opts.write,
    request: { params: opts.params, ...json(createBody) },
    responses: {
      201: jsonContent(z.object({ template: TemplateSchema }), "Created"),
      ...errorResponses(401, 403, 404, 409, 422),
    },
  });
  const getRoute = createRoute({
    method: "get",
    path: p("/{tid}"),
    middleware: opts.read,
    request: { params: tid },
    responses: {
      200: jsonContent(z.object({ template: TemplateSchema })),
      ...errorResponses(401, 403, 404),
    },
  });
  const renameRoute = createRoute({
    method: "patch",
    path: p("/{tid}"),
    middleware: opts.write,
    request: { params: tid, ...json(renameBody) },
    responses: {
      200: jsonContent(z.object({ template: TemplateSchema })),
      ...errorResponses(401, 403, 404, 409, 422),
    },
  });
  const deleteRoute = createRoute({
    method: "delete",
    path: p("/{tid}"),
    middleware: opts.write,
    request: { params: tid },
    responses: { 204: { description: "Deleted" }, ...errorResponses(401, 403, 404, 409) },
  });
  const addColumnRoute = createRoute({
    method: "post",
    path: p("/{tid}/columns"),
    middleware: opts.write,
    request: { params: tid, ...json(addColumnBody) },
    responses: {
      201: jsonContent(z.object({ template: TemplateSchema }), "Created"),
      ...errorResponses(401, 403, 404, 409, 422),
    },
  });
  const patchColumnRoute = createRoute({
    method: "patch",
    path: p("/{tid}/columns/{cid}"),
    middleware: opts.write,
    request: { params: cid, ...json(patchColumnBody) },
    responses: {
      200: jsonContent(z.object({ template: TemplateSchema })),
      ...errorResponses(401, 403, 404, 409, 422),
    },
  });
  const removeColumnRoute = createRoute({
    method: "delete",
    path: p("/{tid}/columns/{cid}"),
    middleware: opts.write,
    request: { params: cid, ...json(removeColumnBody) },
    responses: {
      200: jsonContent(z.object({ template: TemplateSchema })),
      ...errorResponses(401, 403, 404, 409, 422),
    },
  });
  const usageRoute = createRoute({
    method: "get",
    path: p("/{tid}/columns/{cid}/usage"),
    middleware: opts.read,
    request: { params: cid, query: usageQuery },
    responses: {
      200: jsonContent(
        z.object({
          tasks: z.number(),
          projects: z.number(),
          workspaces: z.number().optional(),
          crossesDone: z.boolean(),
        }),
      ),
      ...errorResponses(401, 403, 404),
    },
  });

  /** Tells open boards, and starts the re-map when one was queued (research R5, R9). */
  async function after(env: Env, template: Template, movesStarted = false) {
    if (movesStarted) await wakeMoves(env.WORKFLOW_QUEUE);
    if (template.usage.projects > 0) await announceTemplate(env.WORKFLOW_QUEUE, template.id);
  }

  return new OpenAPIHono<AppEnv>()
    .openapi(listRoute, async (c) => c.json(await listTemplates(c.env.DB, opts.viewOf(c)), 200))
    .openapi(createTemplateRoute, async (c) => {
      const template = await createTemplate(
        c.env.DB,
        opts.viewOf(c),
        c.var.principal,
        valid(c, "json", createBody),
      );
      return c.json({ template }, 201);
    })
    .openapi(getRoute, async (c) => {
      const { tid: id } = valid(c, "param", z.object({})) as unknown as { tid: string };
      return c.json({ template: await getTemplate(c.env.DB, opts.viewOf(c), id) }, 200);
    })
    .openapi(renameRoute, async (c) => {
      const { tid: id } = valid(c, "param", z.object({})) as unknown as { tid: string };
      const template = await renameTemplate(
        c.env.DB,
        opts.viewOf(c),
        c.var.principal,
        id,
        valid(c, "json", renameBody),
      );
      await after(c.env, template);
      return c.json({ template }, 200);
    })
    .openapi(deleteRoute, async (c) => {
      const { tid: id } = valid(c, "param", z.object({})) as unknown as { tid: string };
      await deleteTemplate(c.env.DB, opts.viewOf(c), c.var.principal, id);
      return c.body(null, 204);
    })
    .openapi(addColumnRoute, async (c) => {
      const { tid: id } = valid(c, "param", z.object({})) as unknown as { tid: string };
      const template = await addColumn(
        c.env.DB,
        opts.viewOf(c),
        c.var.principal,
        id,
        valid(c, "json", addColumnBody),
      );
      await after(c.env, template);
      return c.json({ template }, 201);
    })
    .openapi(patchColumnRoute, async (c) => {
      const { tid: id, cid: columnId } = valid(c, "param", z.object({})) as unknown as {
        tid: string;
        cid: string;
      };
      const { template, movesStarted } = await updateColumn(
        c.env.DB,
        opts.viewOf(c),
        c.var.principal,
        id,
        columnId,
        valid(c, "json", patchColumnBody),
        requestVia(c),
      );
      await after(c.env, template, movesStarted);
      return c.json({ template }, 200);
    })
    .openapi(removeColumnRoute, async (c) => {
      const { tid: id, cid: columnId } = valid(c, "param", z.object({})) as unknown as {
        tid: string;
        cid: string;
      };
      const { template, movesStarted } = await removeColumn(
        c.env.DB,
        opts.viewOf(c),
        c.var.principal,
        id,
        columnId,
        valid(c, "json", removeColumnBody),
        requestVia(c),
      );
      await after(c.env, template, movesStarted);
      return c.json({ template }, 200);
    })
    .openapi(usageRoute, async (c) => {
      const { tid: id, cid: columnId } = valid(c, "param", z.object({})) as unknown as {
        tid: string;
        cid: string;
      };
      const usage = await columnUsage(
        c.env.DB,
        opts.viewOf(c),
        id,
        columnId,
        valid(c, "query", usageQuery).category,
      );
      return c.json(usage, 200);
    });
}

const workspaceParams = z.object({ id: z.string() });

const workspaceTemplateRoutes = templateRoutes({
  base: "/api/workspaces/{id}",
  params: workspaceParams,
  read: [requireSession, workspaceAccess("viewer")],
  write: [requireSession, workspaceAccess("admin", { write: true })],
  viewOf: (c) => ({ kind: "workspace", workspaceId: c.var.scope.workspaceId }),
});

const companyTemplateRoutes = templateRoutes({
  base: "/api/admin",
  params: z.object({}),
  read: [requireSession, requireDeploymentAdmin],
  write: [requireSession, requireDeploymentAdmin],
  viewOf: () => ({ kind: "company" }),
});

const workspaceSettingsRoute = createRoute({
  method: "put",
  path: "/api/workspaces/{id}/workflow-settings",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: workspaceParams,
    ...json(
      z
        .object({
          defaultTemplateId: z.string().nullable().optional(),
          allowDetach: z.boolean().optional(),
        })
        .strict(),
    ),
  },
  responses: {
    200: jsonContent(z.object({ settings: WorkflowSettingsSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const companySettingsRoute = createRoute({
  method: "put",
  path: "/api/admin/workflow-settings",
  middleware: [requireSession, requireDeploymentAdmin] as const,
  request: json(z.object({ defaultTemplateId: z.string() }).strict()),
  responses: {
    200: jsonContent(z.object({ defaultTemplateId: z.string() })),
    ...errorResponses(401, 403, 422),
  },
});

export const templateRouteSet = new OpenAPIHono<AppEnv>()
  .route("/", workspaceTemplateRoutes)
  .route("/", companyTemplateRoutes)
  .openapi(workspaceSettingsRoute, async (c) => {
    const settings = await setWorkspaceWorkflow(
      c.env.DB,
      c.var.scope.workspaceId,
      c.var.principal,
      c.req.valid("json"),
    );
    return c.json({ settings }, 200);
  })
  .openapi(companySettingsRoute, async (c) => {
    const result = await setCompanyDefault(
      c.env.DB,
      c.var.principal,
      c.req.valid("json").defaultTemplateId,
    );
    return c.json(result, 200);
  });
