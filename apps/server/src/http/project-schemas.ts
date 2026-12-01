/** OpenAPI shapes for projects and tasks (feature 003 contracts/http-api.md "Shapes"). */
import { z } from "@hono/zod-openapi";
import {
  COLOR_PRESETS,
  COLUMN_ICONS,
  PRIORITIES,
  parseTaskRef,
  STATUS_CATEGORIES,
} from "@ppm/shared";
import { AppError } from "./errors";

export const ProjectSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    templateId: z.string(),
    showSubtasksOnBoard: z.boolean(),
    createdBy: z.string(),
    createdAt: z.number(),
    updatedAt: z.number(),
    archivedAt: z.number().nullable(),
    archivedBy: z.string().nullable(),
    /** Feature 014: the project's public link is on. */
    publicLink: z.boolean(),
  })
  .openapi("Project");

export const ProjectListItemSchema = ProjectSchema.extend({ openTaskCount: z.number() }).openapi(
  "ProjectListItem",
);

export const ColumnSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    category: z.enum(STATUS_CATEGORIES),
    color: z.enum(COLOR_PRESETS),
    icon: z.enum(COLUMN_ICONS),
  })
  .openapi("Column");

/** Feature 009 contracts "MovingColumn": a column this project is still emptying. */
export const MovingColumnSchema = ColumnSchema.extend({ movingTo: z.string() }).openapi(
  "MovingColumn",
);

/** Feature 009: the workflow a project follows. */
export const ProjectTemplateSchema = z
  .object({ id: z.string(), name: z.string(), scope: z.enum(["company", "workspace", "project"]) })
  .openapi("ProjectTemplate");

export const TaskSchema = z
  .object({
    id: z.string(),
    ref: z.string(),
    number: z.number(),
    projectId: z.string(),
    title: z.string(),
    description: z.string().optional(),
    columnId: z.string(),
    statusCategory: z.enum(STATUS_CATEGORIES),
    rank: z.string(),
    priority: z.enum(PRIORITIES),
    dueDate: z.string().nullable(),
    parentId: z.string().nullable(),
    depth: z.number(),
    ancestors: z.array(
      z.object({ id: z.string(), ref: z.string(), number: z.number(), title: z.string() }),
    ),
    progress: z.object({ done: z.number(), total: z.number() }),
    assignees: z.array(
      z.object({
        userId: z.string(),
        name: z.string(),
        image: z.string().nullable(),
        inWorkspace: z.boolean(),
      }),
    ),
    commentCount: z.number(),
    createdBy: z.string(),
    createdAt: z.number(),
    updatedBy: z.string(),
    updatedAt: z.number(),
    archivedAt: z.number().nullable(),
    archivedBy: z.string().nullable(),
    // Feature 009 research R1: names and colours come from the workspace's label list.
    labelIds: z.array(z.string()),
  })
  .openapi("Task");

export const TaskPageSchema = z
  .object({
    items: z.array(TaskSchema),
    nextCursor: z.string().nullable(),
    /** A board column's first page only: its live tasks as the board shows them (feature 005). */
    total: z.number().optional(),
    /** Feature 010: what a filter `q` didn't understand. */
    problems: z.array(z.object({ code: z.string(), raw: z.string() })).optional(),
  })
  .openapi("TaskPage");

export const ArchivePageSchema = z
  .object({
    items: z.array(
      z.object({
        task: TaskSchema,
        archivedByName: z.string().nullable(),
        archivedSubtaskCount: z.number(),
      }),
    ),
    nextCursor: z.string().nullable(),
  })
  .openapi("ArchivePage");

/** The project-key path parameter, e.g. `/projects/ONB`. */
export const projectParams = z.object({ id: z.string(), key: z.string() });
/** The task-ref path parameter, e.g. `/tasks/ONB-1`. */
export const taskParams = z.object({ id: z.string(), ref: z.string() });

/** A ref from a path or body, or NOT_FOUND: an unparsable ref can't name any task. */
export function requireRef(ref: string): { key: string; number: number } {
  const parsed = parseTaskRef(ref);
  if (!parsed) throw new AppError("NOT_FOUND");
  return parsed;
}

/** The task number of a neighbour or parent ref given in a body, which must be in `key`. */
export function numberInProject(ref: string | null | undefined, key: string): number | undefined {
  if (ref === undefined || ref === null) return undefined;
  const parsed = parseTaskRef(ref);
  if (!parsed || parsed.key !== key.toUpperCase()) throw new AppError("VALIDATION_FAILED");
  return parsed.number;
}
