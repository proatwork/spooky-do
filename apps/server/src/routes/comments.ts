/** Comments, a task's timeline and a project's activity (feature 004 contracts/http-api.md). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { commentBodyProblem, isReaction, REACTIONS } from "@ppm/shared";
import type { Context } from "hono";
import {
  ActivityPageSchema,
  CommentBodySchema,
  CommentSchema,
  commentParams,
  NewCommentBodySchema,
  TimelinePageSchema,
  taskTimelineQuery,
  timelineQuery,
} from "../http/comment-schemas";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { projectParams, requireRef, taskParams } from "../http/project-schemas";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { publishToProject } from "../live/publish";
import { workspaceAccess } from "../permissions/workspace-access";
import { setReaction, setResolved, type ThreadWrite } from "../repositories/comment-threads";
import {
  type CommentWrite,
  createComment,
  deleteComment,
  editComment,
} from "../repositories/comments";
import { projectActivity, taskTimeline } from "../repositories/timeline";
import { requestVia } from "./via";

const commentBody = {
  body: { content: { "application/json": { schema: CommentBodySchema } }, required: true },
};

/** The stored text, or VALIDATION_FAILED with why and how long (spec FR-002). */
function checkedBody(body: string): string {
  const problem = commentBodyProblem(body);
  if (problem) throw new AppError("VALIDATION_FAILED", problem);
  return body.trim();
}

const COMMENT_MESSAGE = {
  created: "COMMENT_CREATED",
  updated: "COMMENT_UPDATED",
  deleted: "COMMENT_DELETED",
} as const;

/** Tells the project's other viewers (contracts/live-channel.md, FR-023). */
function publish(c: Context<AppEnv>, kind: keyof typeof COMMENT_MESSAGE, write: CommentWrite) {
  publishToProject(c, {
    type: COMMENT_MESSAGE[kind],
    projectId: write.projectId,
    projectKey: write.projectKey,
    ref: write.ref,
    commentId: write.comment.id,
  });
}

/** Tells the task's other viewers about a reaction or a thread's state (research R14). */
function publishThread(
  c: Context<AppEnv>,
  type: "COMMENT_REACTED" | "THREAD_RESOLVED",
  write: ThreadWrite,
) {
  publishToProject(c, {
    type,
    projectId: write.projectId,
    projectKey: write.projectKey,
    ref: write.ref,
    commentId: write.comment.id,
  });
}

const reactionParams = commentParams.extend({
  emoji: z.string().openapi({ description: `One of ${REACTIONS.join(" ")}` }),
});

const ReactionsSchema = z.object({
  reactions: z.array(z.object({ emoji: z.string(), userIds: z.array(z.string()) })),
});

const reactionRoute = (method: "put" | "delete") =>
  createRoute({
    method,
    path: "/api/workspaces/{id}/comments/{commentId}/reactions/{emoji}",
    middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
    request: { params: reactionParams },
    responses: { 200: jsonContent(ReactionsSchema), ...errorResponses(401, 403, 404, 409, 422) },
  });

const resolvedRoute = (method: "put" | "delete") =>
  createRoute({
    method,
    path: "/api/workspaces/{id}/comments/{commentId}/resolved",
    middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
    request: { params: commentParams },
    responses: {
      200: jsonContent(z.object({ comment: CommentSchema })),
      ...errorResponses(401, 403, 404, 409, 422),
    },
  });

/** The emoji from the path, one of the six (spec Clarifications "Reactions"). */
function reactionOf(emoji: string) {
  if (!isReaction(emoji)) throw new AppError("VALIDATION_FAILED", { reason: "emoji" });
  return emoji;
}

const timelineRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/tasks/{ref}/timeline",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: taskParams, query: taskTimelineQuery },
  responses: { 200: jsonContent(TimelinePageSchema), ...errorResponses(401, 404, 422) },
});

const activityRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/projects/{key}/activity",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: projectParams, query: timelineQuery },
  responses: { 200: jsonContent(ActivityPageSchema), ...errorResponses(401, 404, 422) },
});

const createCommentRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/tasks/{ref}/comments",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: {
    params: taskParams,
    body: { content: { "application/json": { schema: NewCommentBodySchema } }, required: true },
  },
  responses: {
    201: jsonContent(
      z.object({ comment: CommentSchema, task: z.object({ commentCount: z.number() }) }),
      "Created",
    ),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const editCommentRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/comments/{commentId}",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: { params: commentParams, ...commentBody },
  responses: {
    200: jsonContent(z.object({ comment: CommentSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const deleteCommentRoute = createRoute({
  method: "delete",
  path: "/api/workspaces/{id}/comments/{commentId}",
  middleware: [requireSession, workspaceAccess("member", { write: true })] as const,
  request: { params: commentParams },
  responses: {
    200: jsonContent(
      z.object({ comment: CommentSchema, task: z.object({ commentCount: z.number() }) }),
    ),
    ...errorResponses(401, 403, 404, 409),
  },
});

export const commentRoutes = new OpenAPIHono<AppEnv>()
  .openapi(timelineRoute, async (c) => {
    const q = c.req.valid("query");
    const page = await taskTimeline(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      q.cursor,
      q.filter ?? "all",
      q.through,
    );
    return c.json(page, 200);
  })
  .openapi(activityRoute, async (c) => {
    const q = c.req.valid("query");
    const page = await projectActivity(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").key,
      q.cursor,
      q.filter ?? "all",
    );
    return c.json(page, 200);
  })
  .openapi(createCommentRoute, async (c) => {
    const input = c.req.valid("json");
    const write = await createComment(
      c.env.DB,
      c.var.scope,
      requireRef(c.req.valid("param").ref),
      checkedBody(input.body),
      requestVia(c),
      { attachmentIds: input.attachmentIds, parentId: input.parentId ?? null },
    );
    publish(c, "created", write);
    return c.json({ comment: write.comment, task: { commentCount: write.commentCount } }, 201);
  })
  .openapi(editCommentRoute, async (c) => {
    const write = await editComment(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").commentId,
      checkedBody(c.req.valid("json").body),
      requestVia(c),
    );
    publish(c, "updated", write);
    return c.json({ comment: write.comment }, 200);
  })
  .openapi(deleteCommentRoute, async (c) => {
    const write = await deleteComment(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").commentId,
      requestVia(c),
    );
    publish(c, "deleted", write);
    return c.json({ comment: write.comment, task: { commentCount: write.commentCount } }, 200);
  })
  .openapi(reactionRoute("put"), async (c) => {
    const { commentId, emoji } = c.req.valid("param");
    const write = await setReaction(c.env.DB, c.var.scope, commentId, reactionOf(emoji), true);
    publishThread(c, "COMMENT_REACTED", write);
    return c.json({ reactions: write.comment.reactions }, 200);
  })
  .openapi(reactionRoute("delete"), async (c) => {
    const { commentId, emoji } = c.req.valid("param");
    const write = await setReaction(c.env.DB, c.var.scope, commentId, reactionOf(emoji), false);
    publishThread(c, "COMMENT_REACTED", write);
    return c.json({ reactions: write.comment.reactions }, 200);
  })
  .openapi(resolvedRoute("put"), async (c) => {
    const write = await setResolved(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").commentId,
      true,
      requestVia(c),
    );
    publishThread(c, "THREAD_RESOLVED", write);
    return c.json({ comment: write.comment }, 200);
  })
  .openapi(resolvedRoute("delete"), async (c) => {
    const write = await setResolved(
      c.env.DB,
      c.var.scope,
      c.req.valid("param").commentId,
      false,
      requestVia(c),
    );
    publishThread(c, "THREAD_RESOLVED", write);
    return c.json({ comment: write.comment }, 200);
  });
