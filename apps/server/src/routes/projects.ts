/** Projects (feature 003 contracts/http-api.md "Projects"). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { projectDescriptionSchema, projectKeySchema, projectNameSchema } from "@ppm/shared";
import type { AppEnv } from "../http/context";
import {
  ColumnSchema,
  MovingColumnSchema,
  ProjectListItemSchema,
  ProjectSchema,
  ProjectTemplateSchema,
  projectParams,
} from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { wakeMoves } from "../jobs/workflow";
import { publishToProject } from "../live/publish";
import { workspaceAccess } from "../permissions/workspace-access";
import { changeWorkflow, previewWorkflow } from "../repositories/project-workflow";
import {
  createProject,
  getProjectWithColumns,
  listProjects,
  type Project,
  patchProject,
  setProjectArchived,
} from "../repositories/projects";
import { TemplateSchema } from "./templates";
import { requestVia } from "./via";

const workspaceParams = z.object({ id: z.string() });

const publicProject = ({ nextTaskNumber: _next, ...p }: Project) => p;

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects",
  description:
    "List a workspace's projects with their keys. A task's reference is its project key and number, such as ONB-12. Set archived to \"true\" for archived projects.",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: {
    params: workspaceParams,
    query: z.object({ archived: z.enum(["true", "false"]).optional() }),
  },
  responses: { 200: jsonContent(z.array(ProjectListItemSchema)), ...errorResponses(401, 404) },
});

const createProjectRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/projects",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: workspaceParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: projectNameSchema,
            key: projectKeySchema,
            description: projectDescriptionSchema.optional(),
            // Feature 009 FR-019: a template the workspace can use; omitted, its default.
            templateId: z.string().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: jsonContent(
      z.object({ project: ProjectSchema, columns: z.array(ColumnSchema) }),
      "Created",
    ),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects/{key}",
  description:
    "Get a project by key, with its columns (the statuses tasks move through, with their IDs and categories) and its task count. Use column IDs to create or move tasks.",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: projectParams },
  responses: {
    200: jsonContent(
      z.object({
        project: ProjectSchema,
        columns: z.array(ColumnSchema),
        // Feature 009 contracts "Projects (003, extended)".
        movingColumns: z.array(MovingColumnSchema),
        template: ProjectTemplateSchema,
        taskCount: z.number(),
      }),
    ),
    ...errorResponses(401, 404),
  },
});

const archiveRoute = (action: "archive" | "restore") =>
  createRoute({
    method: "post",
    path: `/api/workspaces/{id}/projects/{key}/${action}`,
    middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
    request: { params: projectParams },
    responses: {
      200: jsonContent(z.object({ project: ProjectSchema, taskCount: z.number() })),
      ...errorResponses(401, 403, 404),
    },
  });

const patchRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/projects/{key}",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: projectParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: projectNameSchema.optional(),
            description: projectDescriptionSchema.nullable().optional(),
            showSubtasksOnBoard: z.boolean().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ project: ProjectSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

/** Feature 009 contracts "Projects (003, extended)": what a switch, link or detach would do. */
const previewWorkflowRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects/{key}/workflow/preview",
  middleware: [requireSession, workspaceAccess("admin")] as const,
  request: { params: projectParams, query: z.object({ templateId: z.string().optional() }) },
  responses: {
    200: jsonContent(
      z.object({
        columns: z.array(ColumnSchema.extend({ tasks: z.number() })),
        target: TemplateSchema,
        mapping: z.record(z.string(), z.string()),
      }),
    ),
    ...errorResponses(401, 403, 404),
  },
});

const changeWorkflowRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/projects/{key}/workflow",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: projectParams,
    body: {
      content: {
        "application/json": {
          schema: z.discriminatedUnion("action", [
            z.object({ action: z.literal("detach") }).strict(),
            z
              .object({
                action: z.literal("link"),
                templateId: z.string(),
                mapping: z.record(z.string(), z.string()),
              })
              .strict(),
          ]),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(
      z.object({
        project: ProjectSchema,
        columns: z.array(ColumnSchema),
        movingColumns: z.array(MovingColumnSchema),
        template: ProjectTemplateSchema,
        taskCount: z.number(),
      }),
    ),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

export const projectRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const archived = c.req.valid("query").archived === "true";
    const projects = await listProjects(c.env.DB, c.var.scope, archived);
    return c.json(
      projects.map(({ nextTaskNumber: _n, ...p }) => p),
      200,
    );
  })
  .openapi(createProjectRoute, async (c) => {
    const body = c.req.valid("json");
    const { project, columns } = await createProject(
      c.env.DB,
      c.var.scope,
      {
        name: body.name,
        key: body.key,
        description: body.description || null,
        ...(body.templateId ? { templateId: body.templateId } : {}),
      },
      requestVia(c),
    );
    return c.json({ project: publicProject(project), columns }, 201);
  })
  .openapi(getRoute, async (c) => {
    const { project, ...rest } = await getProjectWithColumns(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
    );
    return c.json({ project: publicProject(project), ...rest }, 200);
  })
  .openapi(patchRoute, async (c) => {
    const body = c.req.valid("json");
    const project = await patchProject(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
      { ...body, ...(body.description === "" ? { description: null } : {}) },
      requestVia(c),
    );
    publishToProject(c, {
      type: "PROJECT_UPDATED",
      projectId: project.id,
      projectKey: project.key,
    });
    return c.json({ project: publicProject(project) }, 200);
  })
  .openapi(archiveRoute("archive"), async (c) => {
    const { project, taskCount } = await setProjectArchived(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
      true,
      requestVia(c),
    );
    publishToProject(c, {
      type: "PROJECT_ARCHIVED",
      projectId: project.id,
      projectKey: project.key,
      byName: c.var.principal.name,
    });
    return c.json({ project: publicProject(project), taskCount }, 200);
  })
  .openapi(archiveRoute("restore"), async (c) => {
    const { project, taskCount } = await setProjectArchived(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
      false,
      requestVia(c),
    );
    publishToProject(c, {
      type: "PROJECT_RESTORED",
      projectId: project.id,
      projectKey: project.key,
    });
    return c.json({ project: publicProject(project), taskCount }, 200);
  })
  .openapi(previewWorkflowRoute, async (c) => {
    const preview = await previewWorkflow(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
      c.req.valid("query").templateId,
    );
    return c.json(preview, 200);
  })
  .openapi(changeWorkflowRoute, async (c) => {
    const { key } = c.req.valid("param");
    const { projectId, projectKey } = await changeWorkflow(
      c.env.DB,
      c.var.scope,
      key,
      c.req.valid("json"),
      requestVia(c),
    );
    await wakeMoves(c.env.WORKFLOW_QUEUE);
    publishToProject(c, { type: "WORKFLOW_CHANGED", projectId, projectKey });
    const { project, ...rest } = await getProjectWithColumns(c.env.DB, c.var.scope, key);
    return c.json({ project: publicProject(project), ...rest }, 200);
  });
