/** Task references for chips (feature 008 contracts/http-api.md, research R8). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { MAX_TASK_REFS, STATUS_CATEGORIES, TASK_REF_PATTERN } from "@ppm/shared";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { workspaceAccess } from "../permissions/workspace-access";
import { lookupTaskRefs } from "../repositories/task-refs";

/** One reference, whole: `ONB-7`. */
const ONE_REF = new RegExp(`^${TASK_REF_PATTERN.source}$`);
/** Upper bound on the query's length: 50 references of at most 14 characters, with commas. */
const MAX_REFS_LENGTH = MAX_TASK_REFS * 15;

export const TaskRefSchema = z
  .object({
    ref: z.string(),
    title: z.string(),
    status: z.object({ name: z.string(), category: z.enum(STATUS_CATEGORIES) }),
  })
  .openapi("TaskRef");

const taskRefsRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/task-refs",
  description:
    "Look up several task references at once (refs: comma-separated, such as ONB-12,ONB-14): the title and status of each live task.",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: {
    params: z.object({ id: z.string() }),
    query: z.object({ refs: z.string().max(MAX_REFS_LENGTH) }),
  },
  responses: {
    200: jsonContent(z.object({ refs: z.array(TaskRefSchema) })),
    ...errorResponses(401, 404, 422),
  },
});

/** `ONB-7,ONB-9` as distinct `[key, number]` pairs; VALIDATION_FAILED for anything else. */
function parseRefs(raw: string): [string, number][] {
  const parts = [...new Set(raw.split(",").map((part) => part.trim()))].filter(Boolean);
  if (parts.length > MAX_TASK_REFS) {
    throw new AppError("VALIDATION_FAILED", { reason: "tooManyRefs", max: MAX_TASK_REFS });
  }
  return parts.map((part) => {
    const m = ONE_REF.exec(part);
    if (!m) throw new AppError("VALIDATION_FAILED", { reason: "badRef", ref: part });
    return [m[1] as string, Number(m[2])];
  });
}

export const taskRefRoutes = new OpenAPIHono<AppEnv>().openapi(taskRefsRoute, async (c) => {
  const refs = await lookupTaskRefs(c.env.DB, c.var.scope, parseRefs(c.req.valid("query").refs));
  return c.json({ refs }, 200);
});
