/**
 * Attachments (feature 008 data-model.md `attachment`, `workspace_file_usage`). Every query
 * filters by the scope's workspace (constitution VI). A write is one context read, then one
 * guarded batch holding the row, the usage, the change record and the read-back (research R2).
 */
import {
  type AttachmentKind,
  type ChangeVia,
  formatTaskRef,
  MAX_BUILTIN_FILE_BYTES,
  MAX_DIRECT_FILE_BYTES,
  type PreviewType,
} from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { changeEventInsert, raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

export interface Attachment {
  id: string;
  kind: AttachmentKind;
  name: string;
  type: string | null;
  previewType: PreviewType | null;
  size: number | null;
  commentId: string | null;
  createdBy: string;
  createdAt: number;
  /** The Dropbox address for a Dropbox link; null for a file. */
  url: string | null;
}

interface AttachmentRow {
  id: string;
  kind: AttachmentKind;
  name: string;
  type: string | null;
  preview_type: PreviewType | null;
  size: number | null;
  comment_id: string | null;
  created_by: string;
  created_at: number;
  url: string | null;
}

const ATTACHMENT_SELECT = sql`a.id, a.kind, a.name, a.type, a.preview_type, a.size, a.comment_id,
  a.created_by, a.created_at, a.url`;

export function toAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    type: row.type,
    previewType: row.preview_type,
    size: row.size,
    commentId: row.comment_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    url: row.url,
  };
}

/** A file anyone who sees the task sees: ready, not removed, and not on a deleted comment. */
const VISIBLE = sql`a.status = 'ready' and a.removed_at is null
  and (a.comment_id is null
    or exists (select 1 from comment c where c.id = a.comment_id and c.deleted_at is null))`;

/** The guard every attachment write shares: the task and its project are still live. */
function liveTask(taskId: string): RawBuilder<unknown> {
  return sql`exists (select 1 from task t join project p on p.id = t.project_id
    where t.id = ${taskId} and t.archived_at is null and p.archived_at is null)`;
}

function assertWritable(ctx: {
  project_archived_at: number | null;
  task_archived_at: number | null;
}) {
  if (ctx.project_archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  if (ctx.task_archived_at !== null) throw new AppError("TASK_ARCHIVED");
}

/** The usage row exists before anything is counted against it. */
const usedBytes = (workspaceId: string) =>
  sql`coalesce((select bytes from workspace_file_usage where workspace_id = ${workspaceId}), 0)`;

// ---------------------------------------------------------------------------------------------
// Upload

export interface UploadContext {
  taskId: string;
  projectId: string;
  projectKey: string;
  ref: string;
  maxFileBytes: number;
  quotaBytes: number;
  usedBytes: number;
  /** The deployment's current location for new uploads; null is built-in storage. */
  locationId: string | null;
}

interface UploadContextRow {
  task_id: string;
  project_id: string;
  project_key: string;
  number: number;
  task_archived_at: number | null;
  project_archived_at: number | null;
  comment_author: string | null;
  comment_deleted_at: number | null;
  comment_files: number;
  max_file_bytes: number;
  workspace_quota_bytes: number;
  used_bytes: number;
  storage_location_id: string | null;
}

/**
 * Everything an upload is checked against, in one read: the live task, the comment (the
 * caller's own, live, with room for another file), the limits, the usage and the location.
 */
export async function uploadContext(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  commentId: string | null,
  maxFilesPerComment: number,
): Promise<UploadContext> {
  const db = getDb(d1);
  const ctx = (
    await db.k.executeQuery(
      sql<UploadContextRow>`select t.id as task_id, t.project_id, p.key as project_key, t.number,
          t.archived_at as task_archived_at, p.archived_at as project_archived_at,
          c.author_id as comment_author, c.deleted_at as comment_deleted_at,
          (select count(*) from attachment f where f.comment_id = c.id and f.removed_at is null)
            as comment_files,
          s.max_file_bytes, s.workspace_quota_bytes, s.storage_location_id,
          ${usedBytes(scope.workspaceId)} as used_bytes
        from task t join project p on p.id = t.project_id
          join deployment_settings s on s.id = 1
          left join comment c on c.id = ${commentId} and c.task_id = t.id
        where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
          and t.number = ${ref.number}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  assertWritable(ctx);
  if (commentId !== null) {
    if (ctx.comment_author === null || ctx.comment_deleted_at !== null) {
      throw new AppError("NOT_FOUND");
    }
    if (ctx.comment_author !== scope.actor.userId) throw new AppError("FORBIDDEN");
    if (ctx.comment_files >= maxFilesPerComment) {
      throw new AppError("VALIDATION_FAILED", { reason: "tooManyFiles", max: maxFilesPerComment });
    }
  }
  return {
    taskId: ctx.task_id,
    projectId: ctx.project_id,
    projectKey: ctx.project_key,
    ref: formatTaskRef(ctx.project_key, ctx.number),
    maxFileBytes: ctx.max_file_bytes,
    quotaBytes: ctx.workspace_quota_bytes,
    usedBytes: ctx.used_bytes,
    locationId: ctx.storage_location_id,
  };
}

export interface NewFile {
  id: string;
  name: string;
  type: string | null;
  previewType: PreviewType | null;
  size: number;
  commentId: string | null;
  objectKey: string;
}

export type AddResult =
  | { ok: true; attachment: Attachment }
  | { ok: false; reason: "archived" | "quota" | "commentGone" | "commentFull" };

/**
 * Records a file already stored in built-in storage (research R2). The insert holds only while the
 * task is live and the workspace's usage plus this file stays within the quota, so two uploads
 * racing for the last bytes can't both win.
 */
export async function addBuiltinFile(
  d1: D1Database,
  scope: WorkspaceScope,
  ctx: UploadContext,
  file: NewFile,
  maxFilesPerComment: number,
  via: ChangeVia,
): Promise<AddResult> {
  const db = getDb(d1);
  const now = Date.now();
  const inserted = sql`exists (select 1 from attachment where id = ${file.id})`;
  const withinQuota = sql`${usedBytes(scope.workspaceId)} + ${file.size}
    <= (select workspace_quota_bytes from deployment_settings where id = 1)`;
  // Checked again at write time, so a comment deleted or filled meanwhile can't take the file.
  const commentLive = sql`exists (select 1 from comment where id = ${file.commentId}
    and deleted_at is null)`;
  const commentRoom = sql`(select count(*) from attachment where comment_id = ${file.commentId}
    and removed_at is null) < ${maxFilesPerComment}`;
  const commentOk = file.commentId === null ? sql`1` : sql`(${commentLive} and ${commentRoom})`;
  const results = await db.batch([
    raw(
      db,
      sql`insert into workspace_file_usage (workspace_id, bytes) values (${scope.workspaceId}, 0)
        on conflict (workspace_id) do nothing`,
    ),
    raw(
      db,
      sql`insert into attachment (id, workspace_id, project_id, task_id, comment_id, kind, status,
          name, type, preview_type, size, location_id, object_key, created_by, created_at)
        select ${file.id}, ${scope.workspaceId}, ${ctx.projectId}, ${ctx.taskId},
          ${file.commentId}, 'file', 'ready', ${file.name}, ${file.type}, ${file.previewType},
          ${file.size}, null, ${file.objectKey}, ${scope.actor.userId}, ${now}
        where ${liveTask(ctx.taskId)} and ${commentOk} and ${withinQuota}`,
    ),
    raw(
      db,
      sql`update workspace_file_usage set bytes = bytes + ${file.size}
        where workspace_id = ${scope.workspaceId} and ${inserted}`,
    ),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.projectId,
        subject: { type: "task", id: ctx.taskId },
        action: "attachment.added",
        actorId: scope.actor.userId,
        via,
        changes: {
          attachmentId: file.id,
          name: file.name,
          kind: "file",
          commentId: file.commentId,
        },
        at: now,
      },
      inserted,
    ),
    raw(db, sql`select ${ATTACHMENT_SELECT} from attachment a where a.id = ${file.id}`),
  ]);
  const row = results.at(-1)?.rows[0] as AttachmentRow | undefined;
  if (row) return { ok: true, attachment: toAttachment(row) };
  const state = (
    await db.k.executeQuery(
      sql<{ live: number; comment_live: number; comment_room: number }>`select
        ${liveTask(ctx.taskId)} as live, ${commentLive} as comment_live,
        ${commentRoom} as comment_room`.compile(db.k),
    )
  ).rows[0];
  if (!state?.live) return { ok: false, reason: "archived" };
  if (file.commentId !== null && !state.comment_live) return { ok: false, reason: "commentGone" };
  if (file.commentId !== null && !state.comment_room) return { ok: false, reason: "commentFull" };
  return { ok: false, reason: "quota" };
}

// ---------------------------------------------------------------------------------------------
// Read

export interface TaskFiles {
  files: Attachment[];
  /** The largest file the current location takes, so the app can refuse one before sending it. */
  maxFileBytes: number;
  usage: { used: number; quota: number } | null;
}

/** The task's visible files, its comments' included, newest first, and the usage for Admins. */
export async function listTaskFiles(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
): Promise<TaskFiles> {
  const db = getDb(d1);
  const task = sql`(select t.id from task t join project p on p.id = t.project_id
    where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key} and t.number = ${ref.number})`;
  const [found, files, usage] = await db.batch([
    raw(db, sql`select ${task} as id`),
    raw(
      db,
      sql`select ${ATTACHMENT_SELECT} from attachment a
        where a.workspace_id = ${scope.workspaceId} and a.task_id = ${task} and ${VISIBLE}
        order by a.created_at desc, a.id desc`,
    ),
    raw(
      db,
      sql`select ${usedBytes(scope.workspaceId)} as used, workspace_quota_bytes as quota,
          max_file_bytes, storage_location_id from deployment_settings where id = 1`,
    ),
  ]);
  if (!(found?.rows[0] as { id: string | null } | undefined)?.id) throw new AppError("NOT_FOUND");
  const u = usage?.rows[0] as
    | { used: number; quota: number; max_file_bytes: number; storage_location_id: string | null }
    | undefined;
  return {
    files: ((files?.rows ?? []) as unknown as AttachmentRow[]).map(toAttachment),
    maxFileBytes:
      u?.storage_location_id != null
        ? MAX_DIRECT_FILE_BYTES
        : Math.min(u?.max_file_bytes ?? MAX_BUILTIN_FILE_BYTES, MAX_BUILTIN_FILE_BYTES),
    usage: scope.role === "admin" && u ? { used: u.used, quota: u.quota } : null,
  };
}

export interface StoredFile {
  attachment: Attachment;
  objectKey: string;
  locationId: string | null;
}

/** A visible file of the workspace, for its download (FR-005). */
export async function loadFile(
  d1: D1Database,
  scope: WorkspaceScope,
  attachmentId: string,
): Promise<StoredFile> {
  const db = getDb(d1);
  const row = (
    await db.k.executeQuery(
      sql<AttachmentRow & { object_key: string | null; location_id: string | null }>`
        select ${ATTACHMENT_SELECT}, a.object_key, a.location_id from attachment a
        where a.id = ${attachmentId} and a.workspace_id = ${scope.workspaceId}
          and a.kind = 'file' and ${VISIBLE}`.compile(db.k),
    )
  ).rows[0];
  if (!row?.object_key) throw new AppError("NOT_FOUND");
  return { attachment: toAttachment(row), objectKey: row.object_key, locationId: row.location_id };
}

// ---------------------------------------------------------------------------------------------
// Remove

export interface RemoveResult {
  attachmentId: string;
  projectId: string;
  projectKey: string;
  ref: string;
}

interface RemoveContextRow {
  id: string;
  task_id: string;
  project_id: string;
  project_key: string;
  number: number;
  name: string;
  kind: AttachmentKind;
  size: number | null;
  location_id: string | null;
  comment_id: string | null;
  created_by: string;
  task_archived_at: number | null;
  project_archived_at: number | null;
}

/** Removes a file for everyone (FR-006): its uploader or a workspace Admin, on a live task. */
export async function removeAttachment(
  d1: D1Database,
  scope: WorkspaceScope,
  attachmentId: string,
  via: ChangeVia,
): Promise<RemoveResult> {
  const db = getDb(d1);
  const ctx = (
    await db.k.executeQuery(
      sql<RemoveContextRow>`select a.id, a.task_id, a.project_id, p.key as project_key, t.number,
          a.name, a.kind, a.size, a.location_id, a.comment_id, a.created_by,
          t.archived_at as task_archived_at, p.archived_at as project_archived_at
        from attachment a join task t on t.id = a.task_id join project p on p.id = t.project_id
        where a.id = ${attachmentId} and a.workspace_id = ${scope.workspaceId}
          and ${VISIBLE}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  if (ctx.created_by !== scope.actor.userId && scope.role !== "admin") {
    throw new AppError("FORBIDDEN");
  }
  assertWritable(ctx);

  const now = Date.now();
  const builtinBytes = ctx.kind === "file" && ctx.location_id === null ? (ctx.size ?? 0) : 0;
  // Each statement holds only if the one before it changed a row (`changes()` in the batch's one
  // connection), so two removals racing can't both record the change or release the bytes.
  const previousChanged = sql`changes() = 1`;
  const results = await db.batch([
    raw(
      db,
      sql`update attachment set removed_at = ${now}, removed_by = ${scope.actor.userId}
        where id = ${ctx.id} and removed_at is null and ${liveTask(ctx.task_id)}`,
    ),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.task_id },
        action: "attachment.removed",
        actorId: scope.actor.userId,
        via,
        changes: {
          attachmentId: ctx.id,
          name: ctx.name,
          kind: ctx.kind,
          commentId: ctx.comment_id,
        },
        at: now,
      },
      previousChanged,
    ),
    raw(
      db,
      sql`update workspace_file_usage set bytes = max(bytes - ${builtinBytes}, 0)
        where workspace_id = ${scope.workspaceId} and ${previousChanged}`,
    ),
  ]);
  if ((results[0]?.changes ?? 0) === 0) {
    // Removed or archived since the read.
    throw new AppError("NOT_FOUND");
  }
  return {
    attachmentId: ctx.id,
    projectId: ctx.project_id,
    projectKey: ctx.project_key,
    ref: formatTaskRef(ctx.project_key, ctx.number),
  };
}

// ---------------------------------------------------------------------------------------------
// Retention (research R11)

export interface PurgeCandidate {
  id: string;
  objectKey: string | null;
  locationId: string | null;
  /** When it became due: its removal, or its creation for drafts and unfinished uploads. */
  at: number;
}

export interface PurgeCutoffs {
  /** Drafts and unfinished uploads created before this go. */
  unfinishedBefore: number;
  /** Files removed before this go. */
  removedBefore: number;
}

/** Whether a row is due for purging; repeated wherever rows are deleted, so a draft posted meanwhile stays. */
const due = (c: PurgeCutoffs, alias = "") => {
  const col = (name: string) => sql.raw(alias ? `${alias}.${name}` : name);
  return sql`((${col("status")} != 'ready' and ${col("created_at")} < ${c.unfinishedBefore})
    or (${col("removed_at")} is not null and ${col("removed_at")} < ${c.removedBefore}))`;
};

/**
 * Rows due for purging, oldest first, after `after` (a cursor of the last page), at most `limit`.
 * The cursor moves past rows a store couldn't delete, so they don't block the rest.
 */
export async function purgeCandidates(
  d1: D1Database,
  cutoffs: PurgeCutoffs,
  after: { at: number; id: string } | null,
  limit: number,
): Promise<PurgeCandidate[]> {
  const db = getDb(d1);
  const at = sql`coalesce(removed_at, created_at)`;
  const past = after
    ? sql`and (${at} > ${after.at} or (${at} = ${after.at} and id > ${after.id}))`
    : sql``;
  const rows = (
    await db.k.executeQuery(
      sql<{ id: string; object_key: string | null; location_id: string | null; at: number }>`
        select id, object_key, location_id, ${at} as at from attachment
        where ${due(cutoffs)} ${past}
        order by at, id limit ${limit}`.compile(db.k),
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    objectKey: r.object_key,
    locationId: r.location_id,
    at: r.at,
  }));
}

/**
 * Deletes purged rows that are still due. A draft still counts toward its workspace's usage, so
 * that is released here; a removed file's bytes were released when it was removed.
 */
export async function deletePurged(
  d1: D1Database,
  ids: readonly string[],
  cutoffs: PurgeCutoffs,
): Promise<void> {
  if (ids.length === 0) return;
  const db = getDb(d1);
  const list = JSON.stringify(ids);
  const picked = sql`a.id in (select value from json_each(${list})) and ${due(cutoffs, "a")}`;
  await db.batch([
    raw(
      db,
      sql`update workspace_file_usage set bytes = max(bytes - coalesce((select sum(a.size)
          from attachment a where a.workspace_id = workspace_file_usage.workspace_id
            and ${picked} and a.status = 'draft' and a.removed_at is null
            and a.location_id is null), 0), 0)
        where workspace_id in (select a.workspace_id from attachment a where ${picked})`,
    ),
    raw(
      db,
      sql`delete from attachment where id in (select a.id from attachment a where ${picked})`,
    ),
  ]);
}
