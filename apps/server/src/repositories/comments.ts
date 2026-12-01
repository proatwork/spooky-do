/**
 * Comments (feature 004 data-model.md `comment`, `comment_mention`). Every query filters by the
 * scope's workspace (constitution VI). Each write is one context read, then one guarded batch
 * holding the comment, its mentions, the task's counter, the change record and the read-back
 * (research R13: 4 queries with the session and access checks).
 */
import { type ChangeVia, formatTaskRef, parseMentions } from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { newId } from "../lib/ids";
import {
  attachmentChangeEvents,
  claimableDrafts,
  commentBuiltinBytes,
  commentFiles,
} from "./attachments";
import { changeEventInsert, raw } from "./change-events";
import { type Db, getDb } from "./db";
import type { WorkspaceScope } from "./scope";

export interface Comment {
  id: string;
  taskId: string;
  authorId: string;
  body: string | null;
  createdAt: number;
  editedAt: number | null;
  deletedAt: number | null;
  deletedBy: string | null;
  mentions: string[];
  /** The comment's live files, oldest first (feature 008 contracts "Comment"). */
  attachmentIds: string[];
  /** The top-level comment a reply sits under; null for a top-level comment (feature 008 R6). */
  parentId: string | null;
  /** Who resolved this thread and when; only top-level comments are resolved. */
  resolved: { by: string; at: number } | null;
  /** Each emoji with the people who chose it, in the order the emoji were first chosen. */
  reactions: { emoji: string; userIds: string[] }[];
}

export interface CommentRow {
  id: string;
  task_id: string;
  author_id: string;
  body: string | null;
  created_at: number;
  edited_at: number | null;
  deleted_at: number | null;
  deleted_by: string | null;
  /** A JSON array of user IDs, from `json_group_array`. */
  mentions: string | null;
  /** A JSON array of attachment IDs, from `json_group_array`. */
  attachment_ids: string | null;
  parent_id: string | null;
  resolved_at: number | null;
  resolved_by: string | null;
  /** A JSON array of `{emoji, userIds}`. */
  reactions: string | null;
}

/**
 * The columns a Comment derives from its own row and the tables around it (feature 008):
 * mentions, live files oldest first, the thread fields and the reactions, for the comment
 * aliased `c`, each named `{prefix}{column}`.
 */
export function commentDerived(prefix = "") {
  const as = (name: string) => sql.raw(`${prefix}${name}`);
  return sql`c.parent_id as ${as("parent_id")}, c.resolved_at as ${as("resolved_at")},
    c.resolved_by as ${as("resolved_by")},
    (select json_group_array(m.user_id) from comment_mention m where m.comment_id = c.id)
      as ${as("mentions")},
    (select json_group_array(id) from (select a.id from attachment a
      where a.comment_id = c.id and a.workspace_id = c.workspace_id and a.status = 'ready'
        and a.removed_at is null order by a.created_at, a.id)) as ${as("attachment_ids")},
    (select json_group_array(json_object('emoji', g.emoji, 'userIds', json(g.users)))
      from (select r.emoji, json_group_array(r.user_id) as users, min(r.created_at) as first_at
        from (select emoji, user_id, created_at from comment_reaction
          where comment_id = c.id order by created_at, user_id) r
        group by r.emoji order by first_at, r.emoji) g) as ${as("reactions")}`;
}

/** Columns for a Comment, from `comment c`. */
export const COMMENT_SELECT = sql`c.id, c.task_id, c.author_id, c.body, c.created_at, c.edited_at,
  c.deleted_at, c.deleted_by, ${commentDerived()}`;

export function toComment(row: CommentRow): Comment {
  const mentions = row.body === null ? [] : (JSON.parse(row.mentions ?? "[]") as string[]);
  return {
    id: row.id,
    taskId: row.task_id,
    authorId: row.author_id,
    body: row.body,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    deletedAt: row.deleted_at,
    deletedBy: row.deleted_by,
    mentions: mentions.sort(),
    attachmentIds: row.body === null ? [] : (JSON.parse(row.attachment_ids ?? "[]") as string[]),
    parentId: row.parent_id,
    resolved:
      row.resolved_at !== null && row.resolved_by !== null
        ? { by: row.resolved_by, at: row.resolved_at }
        : null,
    // A deleted comment's reactions go with it (spec Edge Cases).
    // SQLite doesn't promise the order inside a group, so the people are sorted here.
    reactions:
      row.body === null
        ? []
        : (JSON.parse(row.reactions ?? "[]") as { emoji: string; userIds: string[] }[]).map(
            (r) => ({ emoji: r.emoji, userIds: [...r.userIds].sort() }),
          ),
  };
}

/** What a comment write returns, and what the route publishes live. */
export interface CommentWrite {
  comment: Comment;
  commentCount: number;
  projectId: string;
  projectKey: string;
  ref: string;
}

/**
 * Of `ids`, those who may be mentioned: members of the workspace and deployment admins
 * (research R6). A JSON array, so any number of IDs costs one bound parameter.
 */
function eligibleMentions(scope: WorkspaceScope, ids: string[]): RawBuilder<string> {
  return sql<string>`(select json_group_array(u.id) from "user" u
    where u.id in (select value from json_each(${JSON.stringify(ids)}))
      and (u.role = 'deployment_admin' or exists (select 1 from member m
        where m.organizationId = ${scope.workspaceId} and m.userId = u.id)))`;
}

/** Refuses mentions of anyone `allowed` doesn't contain (NOT_A_MEMBER, research R6). */
function assertMentionable(wanted: string[], allowed: Set<string>) {
  const notMembers = wanted.filter((id) => !allowed.has(id));
  if (notMembers.length > 0) throw new AppError("NOT_A_MEMBER", { userIds: notMembers });
}

function assertWritable(ctx: {
  project_archived_at: number | null;
  task_archived_at: number | null;
}) {
  if (ctx.project_archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  if (ctx.task_archived_at !== null) throw new AppError("TASK_ARCHIVED");
}

/** The guard every comment write shares: the task and its project are still live. */
function liveTask(taskId: string): RawBuilder<unknown> {
  return sql`exists (select 1 from task t join project p on p.id = t.project_id
    where t.id = ${taskId} and t.archived_at is null and p.archived_at is null)`;
}

/** The mention rows for a comment, inserted only when `guard` holds. */
function insertMentions(
  db: Db,
  scope: WorkspaceScope,
  commentId: string,
  userIds: string[],
  guard: RawBuilder<unknown>,
): Compilable[] {
  if (userIds.length === 0) return [];
  return [
    raw(
      db,
      sql`insert or ignore into comment_mention (comment_id, user_id, workspace_id)
        select ${commentId}, value, ${scope.workspaceId} from json_each(${JSON.stringify(userIds)})
        where ${guard}`,
    ),
  ];
}

/** The comment and its task's count after a write, as the batch's last statement. */
function readBack(db: Db, commentId: string): Compilable {
  return raw(
    db,
    sql`select ${COMMENT_SELECT}, t.comment_count from comment c join task t on t.id = c.task_id
      where c.id = ${commentId}`,
  );
}

function fromReadBack(results: { rows: Record<string, unknown>[] }[]) {
  const row = results.at(-1)?.rows[0] as (CommentRow & { comment_count: number }) | undefined;
  if (!row) throw new AppError("NOT_FOUND");
  return { comment: toComment(row), commentCount: row.comment_count };
}

// ---------------------------------------------------------------------------------------------
// Create

interface CreateContext {
  task_id: string;
  project_id: string;
  project_key: string;
  number: number;
  task_archived_at: number | null;
  project_archived_at: number | null;
  eligible: string;
  claimable: number;
  /** The thread a reply joins: the parent itself, or its own top-level comment. */
  thread_id: string | null;
  thread_author: string | null;
  thread_live: number | null;
}

export interface CreateCommentOptions {
  /** The caller's composer drafts this comment claims (feature 008 research R5). */
  attachmentIds?: readonly string[];
  /**
   * The comment this replies to (feature 008 FR-013). A reply to a reply joins the same
   * top-level comment, so threads stay one level deep.
   */
  parentId?: string | null;
}

/**
 * A live top-level comment of the task, the only kind a reply may sit under. SQLite can't add
 * this check to the table through `ALTER TABLE`, so every write holds it (data-model.md
 * `comment.parent_id`).
 */
function liveThread(threadId: string, taskId: string): RawBuilder<unknown> {
  return sql`exists (select 1 from comment where id = ${threadId} and task_id = ${taskId}
    and parent_id is null and deleted_at is null)`;
}

/**
 * Posts a comment on a task (spec FR-001), with its mentions (FR-011) and its change record. The
 * composer's drafts are claimed in the same batch, each with its `attachment.added` record, and
 * the comment is written only if every one of them can be (feature 008 research R5).
 */
export async function createComment(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  body: string,
  via: ChangeVia,
  options: CreateCommentOptions = {},
): Promise<CommentWrite> {
  const db = getDb(d1);
  const mentions = parseMentions(body);
  const drafts = [...new Set(options.attachmentIds ?? [])];
  const parentId = options.parentId ?? null;
  const now = Date.now();
  const ctx = (
    await db.k.executeQuery(
      sql<CreateContext>`select t.id as task_id, t.project_id, p.key as project_key, t.number,
          t.archived_at as task_archived_at, p.archived_at as project_archived_at,
          ${eligibleMentions(scope, mentions)} as eligible,
          (select count(*) from attachment a
            where ${claimableDrafts(scope, sql.ref("t.id"), drafts, now)}) as claimable,
          tc.id as thread_id, tc.author_id as thread_author,
          (tc.parent_id is null and tc.deleted_at is null) as thread_live
        from task t join project p on p.id = t.project_id
          left join comment pc on pc.id = ${parentId} and pc.task_id = t.id
          left join comment tc on tc.id = coalesce(pc.parent_id, pc.id) and tc.task_id = t.id
        where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
          and t.number = ${ref.number}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  assertWritable(ctx);
  assertMentionable(mentions, new Set(JSON.parse(ctx.eligible) as string[]));
  if (ctx.claimable !== drafts.length) {
    throw new AppError("VALIDATION_FAILED", { reason: "attachmentsUnavailable" });
  }
  const threadId = parentId === null ? null : ctx.thread_id;
  if (parentId !== null && (threadId === null || !ctx.thread_live)) {
    throw new AppError("NOT_FOUND", { reason: "parent" });
  }

  const id = newId();
  const inserted = sql`exists (select 1 from comment where id = ${id})`;
  const threadOk = threadId === null ? sql`1` : liveThread(threadId, ctx.task_id);
  const claimable = claimableDrafts(scope, ctx.task_id, drafts, now);
  // Checked again at write time: a draft purged or claimed meanwhile refuses the whole comment.
  const allClaimable =
    drafts.length === 0
      ? sql`1`
      : sql`(select count(*) from attachment a where ${claimable}) = ${drafts.length}`;
  const results = await db.batch([
    raw(
      db,
      sql`insert into comment (id, workspace_id, project_id, task_id, author_id, body, created_at,
          parent_id)
        select ${id}, ${scope.workspaceId}, ${ctx.project_id}, ${ctx.task_id},
          ${scope.actor.userId}, ${body}, ${now}, ${threadId}
        where ${liveTask(ctx.task_id)} and ${allClaimable} and ${threadOk}`,
    ),
    // A new reply reopens a resolved thread (FR-016).
    ...(threadId === null
      ? []
      : [
          raw(
            db,
            sql`update comment set resolved_at = null, resolved_by = null
              where id = ${threadId} and resolved_at is not null and ${inserted}`,
          ),
        ]),
    ...(drafts.length === 0
      ? []
      : [
          raw(
            db,
            sql`update attachment as a set status = 'ready', comment_id = ${id}
              where ${claimable} and ${inserted}`,
          ),
          attachmentChangeEvents(
            db,
            {
              workspaceId: scope.workspaceId,
              projectId: ctx.project_id,
              taskId: ctx.task_id,
              action: "attachment.added",
              actorId: scope.actor.userId,
              via,
              at: now,
            },
            sql`a.comment_id = ${id} and a.id in (select value from json_each(${JSON.stringify(drafts)}))`,
          ),
        ]),
    ...insertMentions(db, scope, id, mentions, inserted),
    raw(
      db,
      sql`update task set comment_count = comment_count + 1
        where id = ${ctx.task_id} and ${inserted}`,
    ),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.task_id },
        action: "comment.created",
        actorId: scope.actor.userId,
        via,
        // Feature 006 research R4: who to notify, as IDs only. A reply names its thread and the
        // thread's author, who is told directly (feature 008 research R7).
        changes:
          threadId === null
            ? { commentId: id, mentionIds: mentions }
            : {
                commentId: id,
                mentionIds: mentions,
                parentId: threadId,
                parentAuthorId: ctx.thread_author,
              },
        at: now,
      },
      inserted,
    ),
    readBack(db, id),
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    // Archived since the read: say which. Otherwise the thread or a draft went meanwhile.
    const again = await createContextState(db, ctx.task_id);
    assertWritable(again);
    if (threadId !== null) {
      const live = (
        await db.k.executeQuery(
          sql<{ live: number }>`select ${liveThread(threadId, ctx.task_id)} as live`.compile(db.k),
        )
      ).rows[0];
      if (!live?.live) throw new AppError("NOT_FOUND", { reason: "parent" });
    }
    if (drafts.length > 0) {
      throw new AppError("VALIDATION_FAILED", { reason: "attachmentsUnavailable" });
    }
    throw new AppError("TASK_ARCHIVED");
  }
  return {
    ...fromReadBack(results),
    projectId: ctx.project_id,
    projectKey: ctx.project_key,
    ref: formatTaskRef(ctx.project_key, ctx.number),
  };
}

async function createContextState(db: Db, taskId: string) {
  const row = await db.k
    .selectFrom("task as t")
    .innerJoin("project as p", "p.id", "t.project_id")
    .select(["t.archived_at as task_archived_at", "p.archived_at as project_archived_at"])
    .where("t.id", "=", taskId)
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

// ---------------------------------------------------------------------------------------------
// Edit and delete

interface CommentContext {
  id: string;
  task_id: string;
  project_id: string;
  project_key: string;
  number: number;
  author_id: string;
  body: string | null;
  deleted_at: number | null;
  task_archived_at: number | null;
  project_archived_at: number | null;
  current_mentions: string;
  eligible: string | null;
}

/** One read: the comment, its task's and project's state, and who it may mention. */
async function commentContext(
  db: Db,
  scope: WorkspaceScope,
  commentId: string,
  mentions: string[] | null,
): Promise<CommentContext> {
  const ctx = (
    await db.k.executeQuery(
      sql<CommentContext>`select c.id, c.task_id, c.project_id, p.key as project_key, t.number,
          c.author_id, c.body, c.deleted_at,
          t.archived_at as task_archived_at, p.archived_at as project_archived_at,
          (select json_group_array(m.user_id) from comment_mention m where m.comment_id = c.id)
            as current_mentions,
          ${mentions === null ? sql`null` : eligibleMentions(scope, mentions)} as eligible
        from comment c join task t on t.id = c.task_id join project p on p.id = c.project_id
        where c.id = ${commentId} and c.workspace_id = ${scope.workspaceId}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  return ctx;
}

/** After a refused guarded write: the error that explains it. */
async function explainRefusal(db: Db, scope: WorkspaceScope, commentId: string): Promise<never> {
  const now = await commentContext(db, scope, commentId, null);
  if (now.deleted_at !== null) throw new AppError("COMMENT_DELETED");
  assertWritable(now);
  throw new AppError("INTERNAL_ERROR");
}

function written(ctx: CommentContext, results: { rows: Record<string, unknown>[] }[]) {
  return {
    ...fromReadBack(results),
    projectId: ctx.project_id,
    projectKey: ctx.project_key,
    ref: formatTaskRef(ctx.project_key, ctx.number),
  };
}

/**
 * Replaces a comment's text (spec FR-003). Only its author, and only while it isn't deleted.
 * People the comment already mentions may stay mentioned after they've left (research R6).
 */
export async function editComment(
  d1: D1Database,
  scope: WorkspaceScope,
  commentId: string,
  body: string,
  via: ChangeVia,
): Promise<CommentWrite> {
  const db = getDb(d1);
  const mentions = parseMentions(body);
  const ctx = await commentContext(db, scope, commentId, mentions);
  if (ctx.author_id !== scope.actor.userId) throw new AppError("FORBIDDEN");
  if (ctx.deleted_at !== null) throw new AppError("COMMENT_DELETED");
  assertWritable(ctx);
  const current = JSON.parse(ctx.current_mentions) as string[];
  assertMentionable(
    mentions,
    new Set([...(JSON.parse(ctx.eligible ?? "[]") as string[]), ...current]),
  );
  if (body === ctx.body) return written(ctx, await db.batch([readBack(db, commentId)]));

  const now = Date.now();
  const edited = sql`exists (select 1 from comment where id = ${commentId} and edited_at = ${now}
    and body = ${body})`;
  const results = await db.batch([
    raw(
      db,
      sql`update comment set body = ${body}, edited_at = ${now}
        where id = ${commentId} and author_id = ${scope.actor.userId} and deleted_at is null
          and ${liveTask(ctx.task_id)}`,
    ),
    raw(db, sql`delete from comment_mention where comment_id = ${commentId} and ${edited}`),
    ...insertMentions(db, scope, commentId, mentions, edited),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.task_id },
        action: "comment.edited",
        actorId: scope.actor.userId,
        via,
        // Feature 006 research R4: only people mentioned by this edit are notified.
        changes: { commentId, addedMentionIds: mentions.filter((m) => !current.includes(m)) },
        at: now,
      },
      edited,
    ),
    readBack(db, commentId),
  ]);
  if ((results[0]?.changes ?? 0) === 0) return explainRefusal(db, scope, commentId);
  return written(ctx, results);
}

/**
 * Deletes a comment (spec FR-004): its text is gone for good, the row stays for the placeholder.
 * Its author, or a workspace or deployment admin.
 */
export async function deleteComment(
  d1: D1Database,
  scope: WorkspaceScope,
  commentId: string,
  via: ChangeVia,
): Promise<CommentWrite> {
  const db = getDb(d1);
  const ctx = await commentContext(db, scope, commentId, null);
  const byAuthor = ctx.author_id === scope.actor.userId;
  if (!byAuthor && scope.role !== "admin") throw new AppError("FORBIDDEN");
  if (ctx.deleted_at !== null) throw new AppError("COMMENT_DELETED");
  assertWritable(ctx);

  const now = Date.now();
  // Deleted by this batch, and not yet recorded: a second delete in the same millisecond
  // (a double-click) finds the record already there and changes nothing.
  const deleted = sql`exists (select 1 from comment where id = ${commentId}
    and deleted_at = ${now} and deleted_by = ${scope.actor.userId})
    and not exists (select 1 from change_event where subject_type = 'task'
      and subject_id = ${ctx.task_id} and action = 'comment.deleted'
      and json_extract(changes, '$.commentId') = ${commentId})`;
  const results = await db.batch([
    raw(
      db,
      sql`update comment set body = null, deleted_at = ${now}, deleted_by = ${scope.actor.userId}
        where id = ${commentId} and deleted_at is null and ${liveTask(ctx.task_id)}`,
    ),
    // A deleted comment mentions nobody (data-model.md `comment_mention`), and its reactions go
    // with it (feature 008 spec Edge Cases).
    raw(db, sql`delete from comment_mention where comment_id = ${commentId} and ${deleted}`),
    raw(db, sql`delete from comment_reaction where comment_id = ${commentId} and ${deleted}`),
    raw(
      db,
      sql`update task set comment_count = comment_count - 1
        where id = ${ctx.task_id} and ${deleted}`,
    ),
    // Its files go with it (feature 008 FR-007): the bytes, a record each, then the rows. These
    // come before the comment's own record, whose insert ends the `deleted` guard.
    raw(
      db,
      sql`update workspace_file_usage set bytes = max(bytes - ${commentBuiltinBytes(scope, commentId)}, 0)
        where workspace_id = ${scope.workspaceId} and ${deleted}`,
    ),
    attachmentChangeEvents(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        taskId: ctx.task_id,
        action: "attachment.removed",
        actorId: scope.actor.userId,
        via,
        at: now,
      },
      sql`${commentFiles(scope, commentId)} and ${deleted}`,
    ),
    raw(
      db,
      sql`update attachment as a set removed_at = ${now}, removed_by = ${scope.actor.userId}
        where ${commentFiles(scope, commentId)} and ${deleted}`,
    ),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.task_id },
        action: "comment.deleted",
        actorId: scope.actor.userId,
        via,
        changes: { commentId, byAuthor },
        at: now,
      },
      deleted,
    ),
    readBack(db, commentId),
  ]);
  if ((results[0]?.changes ?? 0) === 0) return explainRefusal(db, scope, commentId);
  return written(ctx, results);
}
