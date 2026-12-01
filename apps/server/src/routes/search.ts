/** Search (feature 010 contracts/http-api.md "Search"). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { isValidTimeZone, MAX_QUERY_LENGTH, PRIORITIES, STATUS_CATEGORIES } from "@ppm/shared";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { resolveScope } from "../permissions/workspace-access";
import { clock } from "../ports/clock";
import { type SearchWhere, searchTasks } from "../repositories/search";

const SegmentSchema = z.object({ text: z.string(), match: z.boolean() }).openapi("Segment");

export const SearchProblemSchema = z
  .object({ code: z.string(), raw: z.string() })
  .openapi("SearchProblem");

const SearchResultSchema = z
  .object({
    task: z.object({
      id: z.string(),
      ref: z.string(),
      title: z.string(),
      columnId: z.string(),
      statusCategory: z.enum(STATUS_CATEGORIES),
      priority: z.enum(PRIORITIES),
      dueDate: z.string().nullable(),
      archivedAt: z.number().nullable(),
    }),
    workspace: z.object({ id: z.string(), name: z.string() }),
    project: z.object({ key: z.string(), name: z.string() }),
    column: z.object({ name: z.string() }),
    ancestors: z.array(
      z.object({ id: z.string(), ref: z.string(), number: z.number(), title: z.string() }),
    ),
    title: z.array(SegmentSchema),
    excerpt: z.array(SegmentSchema).nullable(),
    comment: z
      .object({
        id: z.string(),
        excerpt: z.array(SegmentSchema),
        eventId: z.string().nullable(),
        sequence: z.number().nullable(),
      })
      .nullable(),
  })
  .openapi("SearchResult");

const searchRoute = createRoute({
  method: "get",
  path: "/api/search",
  description:
    'Search tasks across your workspaces (and comments too, with comments "1"). q is free text plus filters: assignee:me or assignee:<name>, status:"In review", is:open|done|backlog|todo|in_progress|cancelled|archived, priority:high, label:bug, due:today|tomorrow|overdue|this-week|next-week|none or due:<2026-12-31, created:-7d, parent:ONB-12. Put - before a filter to exclude it (-label:bug). workspace and project narrow it; tz is your IANA time zone for relative dates. Paged: pass nextCursor back as cursor for more.',
  middleware: [requireSession] as const,
  request: {
    query: z.object({
      q: z.string().max(MAX_QUERY_LENGTH),
      workspace: z.string().optional(),
      project: z.string().optional(),
      comments: z.enum(["0", "1"]).optional(),
      cursor: z.string().optional(),
      tz: z.string().optional(),
    }),
  },
  responses: {
    200: jsonContent(
      z
        .object({
          items: z.array(SearchResultSchema),
          nextCursor: z.string().nullable(),
          total: z.number(),
          problems: z.array(SearchProblemSchema),
          jump: z.object({ ref: z.string(), workspaceId: z.string() }).nullable(),
        })
        .openapi("SearchPage"),
    ),
    ...errorResponses(401, 404, 422),
  },
});

/** The person's profile time zone (007), else the browser's, else UTC (research R7). */
export function searchTimeZone(profile: string | null, given: string | undefined): string {
  if (profile) return profile;
  return given && isValidTimeZone(given) ? given : "UTC";
}

function lacksCommentScope(principal: AppEnv["Variables"]["principal"]): boolean {
  return principal.plugin !== undefined && !principal.plugin.scopes.includes("comments:read");
}

export const searchRoutes = new OpenAPIHono<AppEnv>().openapi(searchRoute, async (c) => {
  const q = c.req.valid("query");
  const principal = c.var.principal;
  let where: SearchWhere = { kind: "member", userId: principal.userId };
  if (q.workspace) {
    // The usual access check, so deployment admins can search a workspace they open (FR-003).
    const scope = await resolveScope(c, q.workspace, "viewer");
    where = q.project
      ? { kind: "project", workspaceId: scope.workspaceId, key: q.project }
      : { kind: "workspace", workspaceId: scope.workspaceId };
  } else if (q.project) {
    // A project key means nothing without its workspace.
    throw new AppError("VALIDATION_FAILED", { project: "needs workspace" });
  }
  const page = await searchTasks(c.env.DB, {
    q: q.q,
    where,
    actorId: principal.userId,
    // Feature 011: comment text is `comments:read`'s, even through search (review finding).
    comments: q.comments === "1" && !lacksCommentScope(c.var.principal),
    cursor: q.cursor,
    timeZone: searchTimeZone(principal.digest.timeZone, q.tz),
    now: clock().now(),
  });
  return c.json(page, 200);
});
