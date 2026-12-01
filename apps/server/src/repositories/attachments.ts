/**
 * Attachments (feature 008 data-model.md `attachment`, `workspace_file_usage`). Every query
 * filters by the scope's workspace (constitution VI). A write is one context read, then one
 * guarded batch holding the row, the usage, the change record and the read-back (research R2).
 */
import {
  ABANDONED_UPLOAD_MS,
  type AttachmentKind,
  type ChangeVia,
  formatTaskRef,
  MAX_BUILTIN_FILE_BYTES,
  MAX_DIRECT_FILE_BYTES,
  type PreviewType,
} from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import type { StorageLocation } from "../attachments/stores";
import { AppError } from "../http/errors";
import { changeEventInsert, raw } from "./change-events";
import { type Db, getDb } from "./db";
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

/** A connected bucket's columns, as `loc_*`, from `storage_location sl` (null for built-in). */
const LOCATION_SELECT = sql`sl.id as loc_id, sl.endpoint as loc_endpoint, sl.region as loc_region,
  sl.bucket as loc_bucket, sl.access_key_id as loc_access_key_id,
  sl.secret_key_enc as loc_secret_key_enc, sl.last_error as loc_last_error`;

interface LocationColumns {
  loc_id: string | null;
  loc_endpoint: string | null;
  loc_region: string | null;
  loc_bucket: string | null;
  loc_access_key_id: string | null;
  loc_secret_key_enc: string | null;
  loc_last_error: string | null;
}

function toLocation(row: LocationColumns): StorageLocation | null {
  if (row.loc_id === null) return null;
  return {
    id: row.loc_id,
    endpoint: row.loc_endpoint as string,
    region: row.loc_region as string,
    bucket: row.loc_bucket as string,
    accessKeyId: row.loc_access_key_id as string,
    secretKeyEnc: row.loc_secret_key_enc as string,
  };
}

/**
 * Records how a connected bucket's last call went (data-model.md `storage_location.last_error`):
 * a failure's message, or null after a success that follows one, for Admin -> Files.
 */
export async function recordLocationResult(
  d1: D1Database,
  locationId: string,
  error: { failure: "auth" | "unavailable"; message: string } | null,
): Promise<void> {
  const db = getDb(d1);
  // `auth: …` or `unavailable: …`, so Admin -> Files can tell refused keys apart.
  const message =
    error === null
      ? null
      : `${error.failure}: ${error.message}`.slice(0, MAX_LOCATION_ERROR_LENGTH);
  await db.k.executeQuery(
    sql`update storage_location set last_error = ${message},
        last_error_at = ${message === null ? null : Date.now()}
      where id = ${locationId}`.compile(db.k),
  );
}

/** data-model.md `storage_location.last_error`. */
export const MAX_LOCATION_ERROR_LENGTH = 500;

/** The usage row exists before anything is counted against it. */
const usedBytes = (workspaceId: string) =>
  sql`coalesce((select bytes from workspace_file_usage where workspace_id = ${workspaceId}), 0)`;

/**
 * One `attachment.added` or `attachment.removed` record per attachment that `where` selects
 * (`from attachment a where …`), with the same payload a single file's change carries. Several
 * files in one write each get their own sequence after the task's last (data-model.md
 * `change_event.sequence`): SQLite computes the select before inserting, so the maximum is read
 * once and `row_number()` counts on from it.
 */
export function attachmentChangeEvents(
  db: Db,
  input: {
    workspaceId: string;
    projectId: string;
    taskId: string;
    action: "attachment.added" | "attachment.removed";
    actorId: string;
    via: ChangeVia;
    at: number;
  },
  where: RawBuilder<unknown>,
): Compilable {
  return raw(
    db,
    sql`insert into change_event
      (id, workspace_id, project_id, subject_type, subject_id, sequence, action, actor_id, via,
       changes, created_at)
      select lower(hex(randomblob(16))), ${input.workspaceId}, ${input.projectId}, 'task',
        ${input.taskId},
        (select coalesce(max(e.sequence), 0) from change_event e
          where e.subject_type = 'task' and e.subject_id = ${input.taskId})
          + row_number() over (order by a.created_at, a.id),
        ${input.action}, ${input.actorId}, ${input.via},
        json_object('attachmentId', a.id, 'name', a.name, 'kind', a.kind,
          'commentId', a.comment_id),
        ${input.at}
      from attachment a where ${where}`,
  );
}

/**
 * The caller's composer drafts among `ids` that a new comment on `taskId` may claim (research
 * R5): still drafts, on this task, not removed, and younger than the purge cutoff, so a late post
 * fails cleanly instead of pointing at content retention deleted.
 */
export function claimableDrafts(
  scope: WorkspaceScope,
  taskId: RawBuilder<unknown> | string,
  ids: readonly string[],
  now: number,
): RawBuilder<unknown> {
  return sql`a.id in (select value from json_each(${JSON.stringify(ids)}))
    and a.workspace_id = ${scope.workspaceId} and a.task_id = ${taskId}
    and a.status = 'draft' and a.comment_id is null and a.removed_at is null
    and a.created_by = ${scope.actor.userId} and a.created_at >= ${now - ABANDONED_UPLOAD_MS}`;
}

/** The live files a comment holds, the ones its deletion removes (FR-007). */
export const commentFiles = (scope: WorkspaceScope, commentId: string) =>
  sql`a.workspace_id = ${scope.workspaceId} and a.comment_id = ${commentId}
    and a.status = 'ready' and a.removed_at is null`;

/** The bytes of a comment's live built-in files, released from the usage when it's deleted. */
export const commentBuiltinBytes = (scope: WorkspaceScope, commentId: string) =>
  sql`coalesce((select sum(a.size) from attachment a where ${commentFiles(scope, commentId)}
    and a.kind = 'file' and a.location_id is null), 0)`;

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
  location: StorageLocation | null;
  /** Whether that bucket's last call failed, so a success clears its error. */
  locationFailing: boolean;
}

interface UploadContextRow extends LocationColumns {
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
          ${usedBytes(scope.workspaceId)} as used_bytes, ${LOCATION_SELECT}
        from task t join project p on p.id = t.project_id
          join deployment_settings s on s.id = 1
          left join storage_location sl on sl.id = s.storage_location_id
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
    location: toLocation(ctx),
    locationFailing: ctx.loc_last_error !== null,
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
  /**
   * A composer upload before its comment exists (research R5): held as a `draft`, unlisted and
   * with no change record until a comment claims it.
   */
  draft?: boolean;
}

export type AddResult =
  | { ok: true; attachment: Attachment }
  | { ok: false; reason: "archived" | "quota" | "commentGone" | "commentFull" | "moved" };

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
          ${file.commentId}, 'file', ${file.draft ? "draft" : "ready"}, ${file.name}, ${file.type}, ${file.previewType},
          ${file.size}, null, ${file.objectKey}, ${scope.actor.userId}, ${now}
        where ${liveTask(ctx.taskId)} and ${commentOk} and ${withinQuota}`,
    ),
    raw(
      db,
      sql`update workspace_file_usage set bytes = bytes + ${file.size}
        where workspace_id = ${scope.workspaceId} and ${inserted}`,
    ),
    // A draft is recorded when a comment claims it, so an abandoned one leaves no activity.
    ...(file.draft
      ? []
      : [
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
        ]),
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
// Dropbox links (research R13)

/**
 * Attaches a Dropbox link (FR-029): a `dropbox` row with the address and a name, no content and
 * no size, so it uses no quota. Recorded like a file, so activity and events treat it alike.
 */
export async function addDropboxLink(
  d1: D1Database,
  scope: WorkspaceScope,
  ctx: UploadContext,
  link: { id: string; name: string; url: string; commentId: string | null },
  maxFilesPerComment: number,
  via: ChangeVia,
): Promise<AddResult> {
  const db = getDb(d1);
  const now = Date.now();
  const inserted = sql`exists (select 1 from attachment where id = ${link.id})`;
  const commentLive = sql`exists (select 1 from comment where id = ${link.commentId}
    and deleted_at is null)`;
  const commentRoom = sql`(select count(*) from attachment where comment_id = ${link.commentId}
    and removed_at is null) < ${maxFilesPerComment}`;
  const commentOk = link.commentId === null ? sql`1` : sql`(${commentLive} and ${commentRoom})`;
  const results = await db.batch([
    raw(
      db,
      sql`insert into attachment (id, workspace_id, project_id, task_id, comment_id, kind, status,
          name, type, preview_type, size, location_id, object_key, url, created_by, created_at)
        select ${link.id}, ${scope.workspaceId}, ${ctx.projectId}, ${ctx.taskId},
          ${link.commentId}, 'dropbox', 'ready', ${link.name}, null, null, null, null, null,
          ${link.url}, ${scope.actor.userId}, ${now}
        where ${liveTask(ctx.taskId)} and ${commentOk}`,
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
        // The address never goes into changes, events or payloads (FR-030).
        changes: {
          attachmentId: link.id,
          name: link.name,
          kind: "dropbox",
          commentId: link.commentId,
        },
        at: now,
      },
      inserted,
    ),
    raw(db, sql`select ${ATTACHMENT_SELECT} from attachment a where a.id = ${link.id}`),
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
  if (link.commentId !== null && !state.comment_live) return { ok: false, reason: "commentGone" };
  return { ok: false, reason: "commentFull" };
}

// ---------------------------------------------------------------------------------------------
// Direct uploads to a connected bucket (research R3)

/**
 * Accepts one file for a direct upload: a `pending` row at the current location, which shows
 * nowhere and counts toward no quota until it's completed. Held only while the task is live, the
 * comment has room and the location is still the current one.
 */
export async function addPendingFile(
  d1: D1Database,
  scope: WorkspaceScope,
  ctx: UploadContext,
  file: Omit<NewFile, "previewType" | "draft">,
  maxFilesPerComment: number,
): Promise<AddResult> {
  const db = getDb(d1);
  const now = Date.now();
  const commentLive = sql`exists (select 1 from comment where id = ${file.commentId}
    and deleted_at is null)`;
  const commentRoom = sql`(select count(*) from attachment where comment_id = ${file.commentId}
    and removed_at is null) < ${maxFilesPerComment}`;
  const commentOk = file.commentId === null ? sql`1` : sql`(${commentLive} and ${commentRoom})`;
  const current = sql`exists (select 1 from deployment_settings
    where id = 1 and storage_location_id = ${ctx.locationId})`;
  const results = await db.batch([
    raw(
      db,
      sql`insert into attachment (id, workspace_id, project_id, task_id, comment_id, kind, status,
          name, type, preview_type, size, location_id, object_key, created_by, created_at)
        select ${file.id}, ${scope.workspaceId}, ${ctx.projectId}, ${ctx.taskId},
          ${file.commentId}, 'file', 'pending', ${file.name}, ${file.type}, null,
          ${file.size}, ${ctx.locationId}, ${file.objectKey}, ${scope.actor.userId}, ${now}
        where ${liveTask(ctx.taskId)} and ${commentOk} and ${current}`,
    ),
    raw(db, sql`select ${ATTACHMENT_SELECT} from attachment a where a.id = ${file.id}`),
  ]);
  const row = results.at(-1)?.rows[0] as AttachmentRow | undefined;
  if (row) return { ok: true, attachment: toAttachment(row) };
  const state = (
    await db.k.executeQuery(
      sql<{ live: number; comment_live: number; comment_room: number; current: number }>`select
        ${liveTask(ctx.taskId)} as live, ${commentLive} as comment_live,
        ${commentRoom} as comment_room, ${current} as current`.compile(db.k),
    )
  ).rows[0];
  if (!state?.live) return { ok: false, reason: "archived" };
  if (file.commentId !== null && !state.comment_live) return { ok: false, reason: "commentGone" };
  if (file.commentId !== null && !state.comment_room) return { ok: false, reason: "commentFull" };
  return { ok: false, reason: "moved" };
}

export interface PendingFile {
  attachment: Attachment;
  taskId: string;
  projectId: string;
  projectKey: string;
  ref: string;
  objectKey: string;
  location: StorageLocation;
  locationFailing: boolean;
  /** The size the browser announced, which the stored object must match. */
  size: number;
}

/** The caller's own unfinished upload in this workspace, for completing it. */
export async function pendingFile(
  d1: D1Database,
  scope: WorkspaceScope,
  attachmentId: string,
): Promise<PendingFile> {
  const db = getDb(d1);
  const row = (
    await db.k.executeQuery(
      sql<
        AttachmentRow &
          LocationColumns & {
            task_id: string;
            project_id: string;
            project_key: string;
            number: number;
            object_key: string | null;
            task_archived_at: number | null;
            project_archived_at: number | null;
          }
      >`select ${ATTACHMENT_SELECT}, a.task_id, a.project_id, p.key as project_key, t.number,
          a.object_key, t.archived_at as task_archived_at, p.archived_at as project_archived_at,
          ${LOCATION_SELECT}
        from attachment a join task t on t.id = a.task_id join project p on p.id = t.project_id
          left join storage_location sl on sl.id = a.location_id
        where a.id = ${attachmentId} and a.workspace_id = ${scope.workspaceId}
          and a.status = 'pending' and a.created_by = ${scope.actor.userId}`.compile(db.k),
    )
  ).rows[0];
  const location = row ? toLocation(row) : null;
  if (!row?.object_key || !location || row.size === null) throw new AppError("NOT_FOUND");
  assertWritable(row);
  return {
    attachment: toAttachment(row),
    taskId: row.task_id,
    projectId: row.project_id,
    projectKey: row.project_key,
    ref: formatTaskRef(row.project_key, row.number),
    objectKey: row.object_key,
    location,
    locationFailing: row.loc_last_error !== null,
    size: row.size,
  };
}

/**
 * Makes a checked upload a file (research R3): `ready`, with its sniffed preview type, and its
 * `attachment.added` record. Holds only while the task is live and, for a comment's file, the
 * comment is; null when it no longer does.
 */
export async function completePending(
  d1: D1Database,
  scope: WorkspaceScope,
  file: PendingFile,
  previewType: PreviewType | null,
  via: ChangeVia,
  /** A comment-box upload (research R5): a draft, recorded when its comment claims it. */
  draft = false,
): Promise<
  { ok: true; attachment: Attachment } | { ok: false; reason: "archived" | "commentGone" | "done" }
> {
  const db = getDb(d1);
  const now = Date.now();
  const status = draft ? "draft" : "ready";
  const commentOk =
    file.attachment.commentId === null
      ? sql`1`
      : sql`exists (select 1 from comment where id = ${file.attachment.commentId}
          and deleted_at is null)`;
  const results = await db.batch([
    raw(
      db,
      sql`update attachment set status = ${status}, preview_type = ${previewType}
        where id = ${file.attachment.id} and status = 'pending' and ${liveTask(file.taskId)}
          and ${commentOk} and ${draft ? sql`comment_id is null` : sql`1`}`,
    ),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: file.projectId,
        subject: { type: "task", id: file.taskId },
        action: "attachment.added",
        actorId: scope.actor.userId,
        via,
        changes: {
          attachmentId: file.attachment.id,
          name: file.attachment.name,
          kind: "file",
          commentId: file.attachment.commentId,
        },
        at: now,
      },
      draft ? sql`0` : sql`changes() = 1`,
    ),
    raw(
      db,
      sql`select ${ATTACHMENT_SELECT} from attachment a
        where a.id = ${file.attachment.id} and a.status = ${status}`,
    ),
  ]);
  const row = results.at(-1)?.rows[0] as AttachmentRow | undefined;
  // Only the call whose update took the row answers with it; a second complete finds it done.
  if (row && (results[0]?.changes ?? 0) === 1) return { ok: true, attachment: toAttachment(row) };
  if (row) return { ok: false, reason: "done" };
  const state = (
    await db.k.executeQuery(
      sql<{ live: number }>`select ${liveTask(file.taskId)} as live`.compile(db.k),
    )
  ).rows[0];
  return { ok: false, reason: state?.live ? "commentGone" : "archived" };
}

/** Forgets an upload that failed its check (its content is deleted first). */
export async function discardPending(
  d1: D1Database,
  scope: WorkspaceScope,
  attachmentId: string,
): Promise<void> {
  const db = getDb(d1);
  await db.k.executeQuery(
    sql`delete from attachment where id = ${attachmentId}
      and workspace_id = ${scope.workspaceId} and status = 'pending'`.compile(db.k),
  );
}

/** Deletes connected buckets that were replaced and hold no file any more (research R12). */
export async function deleteEmptyRetiredLocations(d1: D1Database): Promise<number> {
  const db = getDb(d1);
  const result = await db.k.executeQuery(
    sql`delete from storage_location where retired_at is not null
      and not exists (select 1 from attachment a where a.location_id = storage_location.id)
      and not exists (select 1 from deployment_settings s
        where s.storage_location_id = storage_location.id)`.compile(db.k),
  );
  return Number(result.numAffectedRows ?? 0);
}

// ---------------------------------------------------------------------------------------------
// Read

export interface TaskFiles {
  files: Attachment[];
  /** The largest file the current location takes, so the app can refuse one before sending it. */
  maxFileBytes: number;
  /** Whether uploads go straight to a connected bucket (research R3) or through the app. */
  direct: boolean;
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
    direct: u?.storage_location_id != null,
    usage: scope.role === "admin" && u ? { used: u.used, quota: u.quota } : null,
  };
}

export interface StoredFile {
  attachment: Attachment;
  objectKey: string;
  locationId: string | null;
  /** Where the file is stored (FR-026): its own location, not the current one. */
  location: StorageLocation | null;
  locationFailing: boolean;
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
      sql<
        AttachmentRow & LocationColumns & { object_key: string | null; location_id: string | null }
      >`
        select ${ATTACHMENT_SELECT}, a.object_key, a.location_id, ${LOCATION_SELECT}
        from attachment a left join storage_location sl on sl.id = a.location_id
        where a.id = ${attachmentId} and a.workspace_id = ${scope.workspaceId}
          and a.kind = 'file' and ${VISIBLE}`.compile(db.k),
    )
  ).rows[0];
  if (!row?.object_key) throw new AppError("NOT_FOUND");
  return {
    attachment: toAttachment(row),
    objectKey: row.object_key,
    locationId: row.location_id,
    location: toLocation(row),
    locationFailing: row.loc_last_error !== null,
  };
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
  location: StorageLocation | null;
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
  const at = sql`coalesce(a.removed_at, a.created_at)`;
  const past = after
    ? sql`and (${at} > ${after.at} or (${at} = ${after.at} and a.id > ${after.id}))`
    : sql``;
  const rows = (
    await db.k.executeQuery(
      sql<
        LocationColumns & {
          id: string;
          object_key: string | null;
          location_id: string | null;
          at: number;
        }
      >`
        select a.id, a.object_key, a.location_id, ${at} as at, ${LOCATION_SELECT}
        from attachment a left join storage_location sl on sl.id = a.location_id
        where ${due(cutoffs, "a")} ${past}
        order by at, a.id limit ${limit}`.compile(db.k),
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    objectKey: r.object_key,
    locationId: r.location_id,
    location: toLocation(r),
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
