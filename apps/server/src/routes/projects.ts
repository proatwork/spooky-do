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
import { publishToProject } from "../live/publish";
import { workspaceAccess } from "../permissions/workspace-access";
import {
  createProject,
  getProjectWithColumns,
  listProjects,
  type Project,
  patchProject,
  setProjectArchived,
} from "../repositories/projects";
import { requestVia } from "./via";

const workspaceParams = z.object({ id: z.string() });

const publicProject = ({ nextTaskNumber: _next, ...p }: Project) => p;

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects",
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
      { name: body.name, key: body.key, description: body.description || null },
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
  });
