/**
 * Reactions and resolved threads (feature 008 User Stories 5 and 6, research R6). Each write is
 * one batch: the guarded change, then a read of the comment with the state that explains a
 * refusal, so a request costs the session, the access check and this batch (budget 3).
 */
import { type ChangeVia, formatTaskRef, type Reaction } from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { raw } from "./change-events";
import { COMMENT_SELECT, type Comment, type CommentRow, toComment } from "./comments";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

export interface ThreadWrite {
  comment: Comment;
  projectId: string;
  projectKey: string;
  ref: string;
}

interface ContextRow extends CommentRow {
  project_id: string;
  project_key: string;
  number: number;
  task_archived_at: number | null;
  project_archived_at: number | null;
}

/** The comment, its task's state and its place, read after the write in the same batch. */
function readContext(scope: WorkspaceScope, commentId: string): RawBuilder<unknown> {
  return sql`select ${COMMENT_SELECT}, c.project_id, p.key as project_key, t.number,
      t.archived_at as task_archived_at, p.archived_at as project_archived_at
    from comment c join task t on t.id = c.task_id join project p on p.id = t.project_id
    where c.id = ${commentId} and c.workspace_id = ${scope.workspaceId}`;
}

/** The guard every write here shares: the comment is live, in the scope, on a live task. */
function liveComment(scope: WorkspaceScope, commentId: string): RawBuilder<unknown> {
  return sql`exists (select 1 from comment c join task t on t.id = c.task_id
      join project p on p.id = t.project_id
    where c.id = ${commentId} and c.workspace_id = ${scope.workspaceId}
      and c.deleted_at is null and t.archived_at is null and p.archived_at is null)`;
}

/** Whether the comment can take a reaction or a thread change; otherwise, why not. */
function assertWritable(ctx: ContextRow | undefined): asserts ctx is ContextRow {
  if (!ctx) throw new AppError("NOT_FOUND");
  if (ctx.deleted_at !== null) throw new AppError("COMMENT_DELETED");
  if (ctx.project_archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  if (ctx.task_archived_at !== null) throw new AppError("TASK_ARCHIVED");
}

function written(ctx: ContextRow): ThreadWrite {
  return {
    comment: toComment(ctx),
    projectId: ctx.project_id,
    projectKey: ctx.project_key,
    ref: formatTaskRef(ctx.project_key, ctx.number),
  };
}

/**
 * Adds or removes the caller's reaction (FR-015). Repeating either changes nothing. Reactions
 * notify nobody and aren't changes on the task (US5 scenario 3), so no change event is written.
 */
export async function setReaction(
  d1: D1Database,
  scope: WorkspaceScope,
  commentId: string,
  emoji: Reaction,
  on: boolean,
): Promise<ThreadWrite> {
  const db = getDb(d1);
  const live = liveComment(scope, commentId);
  const results = await db.batch([
    raw(
      db,
      on
        ? sql`insert or ignore into comment_reaction (comment_id, user_id, emoji, workspace_id,
              created_at)
            select ${commentId}, ${scope.actor.userId}, ${emoji}, ${scope.workspaceId},
              ${Date.now()}
            where ${live}`
        : sql`delete from comment_reaction where comment_id = ${commentId}
            and user_id = ${scope.actor.userId} and emoji = ${emoji} and ${live}`,
    ),
    raw(db, readContext(scope, commentId)),
  ]);
  const ctx = results.at(-1)?.rows[0] as ContextRow | undefined;
  assertWritable(ctx);
  return written(ctx);
}

/**
 * Resolves or reopens a top-level comment's thread (FR-016), any Member or Admin. Recorded as a
 * hidden change, like an edit (research R6); a reply can't be resolved. `resolved_at` and
 * `resolved_by` are set and cleared together, since no table check can (data-model.md).
 */
export async function setResolved(
  d1: D1Database,
  scope: WorkspaceScope,
  commentId: string,
  resolved: boolean,
  via: ChangeVia,
): Promise<ThreadWrite> {
  const db = getDb(d1);
  const now = Date.now();
  const live = liveComment(scope, commentId);
  const action = resolved ? "comment.resolved" : "comment.reopened";
  const results = await db.batch([
    raw(
      db,
      resolved
        ? sql`update comment set resolved_at = ${now}, resolved_by = ${scope.actor.userId}
            where id = ${commentId} and parent_id is null and resolved_at is null and ${live}`
        : sql`update comment set resolved_at = null, resolved_by = null
            where id = ${commentId} and parent_id is null and resolved_at is not null and ${live}`,
    ),
    // Only when the update above changed the row (`changes()` of the batch's previous statement),
    // with the task's next sequence, as `changeEventInsert` computes it.
    raw(
      db,
      sql`insert into change_event
        (id, workspace_id, project_id, subject_type, subject_id, sequence, action, actor_id, via,
          changes, created_at)
        select lower(hex(randomblob(16))), c.workspace_id, c.project_id, 'task', c.task_id,
          coalesce((select max(e.sequence) from change_event e
            where e.subject_type = 'task' and e.subject_id = c.task_id), 0) + 1,
          ${action}, ${scope.actor.userId}, ${via}, json_object('commentId', c.id), ${now}
        from comment c where c.id = ${commentId} and c.workspace_id = ${scope.workspaceId}
          and changes() = 1`,
    ),
    raw(db, readContext(scope, commentId)),
  ]);
  const ctx = results.at(-1)?.rows[0] as ContextRow | undefined;
  if (ctx && ctx.parent_id !== null) {
    throw new AppError("VALIDATION_FAILED", { reason: "reply" });
  }
  assertWritable(ctx);
  // Nothing changed: it was already as asked, which is fine, or it was refused, said above.
  return written(ctx);
}
