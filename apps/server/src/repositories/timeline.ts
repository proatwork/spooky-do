/**
 * A task's timeline and a project's activity (feature 004 research R1, R2, R8, R9): keyset pages
 * of `change_event`, newest first, with comments joined in, then one read for the people and tasks
 * the page refers to (research R13: 4 queries with the session and access checks).
 */
import {
  ACTIVITY_EXCERPT_LENGTH,
  type ChangeVia,
  formatTaskRef,
  parseMentions,
  TIMELINE_PAGE_SIZE,
  TIMELINE_THROUGH_LIMIT,
} from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { raw } from "./change-events";
import { type Comment, type CommentRow, commentDerived, toComment } from "./comments";
import { type Db, getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import { decodeCursor, encodeCursor } from "./tasks";

export type TimelineFilter = "all" | "comments";

export interface Person {
  id: string;
  name: string;
  image: string | null;
  inWorkspace: boolean;
}

/** An entry with no replies of its own: a change, a comment, or a reply under its thread. */
export interface ReplyEntry {
  id: string;
  sequence: number;
  at: number;
  kind: "comment" | "change";
  action: string;
  actorId: string;
  via: ChangeVia;
  changes: Record<string, unknown>;
  /** The comment's current state, on `comment.created` entries of a task's timeline. */
  comment?: Comment;
}

export interface TimelineEntry extends ReplyEntry {
  /** A top-level comment's replies, oldest first (feature 008 research R6). */
  replies?: ReplyEntry[];
}

export interface ActivityEntry extends TimelineEntry {
  task: { id: string; ref: string; title: string } | null;
  /** The first 280 characters of a live comment (spec FR-018). */
  excerpt?: string;
}

export interface TimelinePage<E> {
  items: E[];
  nextCursor: string | null;
  people: Record<string, Person>;
  tasks: Record<string, { ref: string; title: string }>;
  /** Names of every column the entries refer to, removed ones too (feature 009 research R6). */
  columns: Record<string, { name: string }>;
}

/**
 * What neither view lists (research R1, R9): comment edits and deletions, which the comment's own
 * entry shows, reorders within one column, which aren't status changes, and following, which is
 * personal (feature 006 research R11).
 */
const LISTED = sql`e.action not in ('comment.edited', 'comment.deleted', 'task.followed',
    'task.unfollowed', 'comment.resolved', 'comment.reopened')
  and not (e.action = 'task.moved'
    and json_extract(e.changes, '$.fromColumnId') is json_extract(e.changes, '$.columnId'))`;

const ONLY_COMMENTS = (filter: TimelineFilter) =>
  filter === "comments" ? sql`e.action = 'comment.created'` : sql`1`;

/** Event columns, plus the joined comment's as `c_*` (null unless a `comment.created` entry). */
const ENTRY_SELECT = sql`e.id, e.sequence, e.created_at, e.action, e.actor_id, e.via, e.changes,
  c.id as c_id, c.author_id as c_author_id, c.body as c_body, c.created_at as c_created_at,
  c.edited_at as c_edited_at, c.deleted_at as c_deleted_at, c.deleted_by as c_deleted_by,
  ${commentDerived("c_")}`;

const COMMENT_JOIN = (taskId: RawBuilder<unknown>) => sql`left join comment c
  on e.action = 'comment.created' and c.id = json_extract(e.changes, '$.commentId')
  and c.task_id = ${taskId}`;

interface EntryRow {
  id: string;
  sequence: number;
  created_at: number;
  action: string;
  actor_id: string;
  via: ChangeVia;
  changes: string;
  c_id: string | null;
  c_author_id: string | null;
  c_body: string | null;
  c_created_at: number | null;
  c_edited_at: number | null;
  c_deleted_at: number | null;
  c_deleted_by: string | null;
  c_mentions: string | null;
  c_attachment_ids: string | null;
  c_parent_id: string | null;
  c_resolved_at: number | null;
  c_resolved_by: string | null;
  c_reactions: string | null;
}

function toEntry(row: EntryRow, taskId: string | null): TimelineEntry {
  const comment =
    row.c_id && taskId
      ? toComment({
          id: row.c_id,
          task_id: taskId,
          author_id: row.c_author_id as string,
          body: row.c_body,
          created_at: row.c_created_at as number,
          edited_at: row.c_edited_at,
          deleted_at: row.c_deleted_at,
          deleted_by: row.c_deleted_by,
          mentions: row.c_mentions,
          attachment_ids: row.c_attachment_ids,
          parent_id: row.c_parent_id,
          resolved_at: row.c_resolved_at,
          resolved_by: row.c_resolved_by,
          reactions: row.c_reactions,
        } satisfies CommentRow)
      : undefined;
  return {
    id: row.id,
    sequence: row.sequence,
    at: row.created_at,
    kind: row.action === "comment.created" ? "comment" : "change",
    action: row.action,
    actorId: row.actor_id,
    via: row.via,
    changes: JSON.parse(row.changes) as Record<string, unknown>,
    ...(comment ? { comment } : {}),
  };
}

/** Every person and task an entry refers to, for the page's maps (research R8). */
function references(entry: ReplyEntry, extraText?: string) {
  const people = new Set<string>([entry.actorId]);
  const tasks = new Set<string>();
  const columns = new Set<string>();
  const c = entry.changes;
  for (const key of ["columnId", "fromColumnId"]) {
    if (typeof c[key] === "string") columns.add(c[key] as string);
  }
  for (const key of ["added", "removed"]) {
    const list = c[key];
    if (Array.isArray(list)) for (const id of list) if (typeof id === "string") people.add(id);
  }
  for (const key of ["parentId", "fromParentId", "archiveRootId"]) {
    if (typeof c[key] === "string") tasks.add(c[key] as string);
  }
  if (entry.comment) {
    people.add(entry.comment.authorId);
    if (entry.comment.deletedBy) people.add(entry.comment.deletedBy);
    for (const id of entry.comment.mentions) people.add(id);
    // Feature 008: who resolved the thread and who reacted, for their names (US5, US6).
    if (entry.comment.resolved) people.add(entry.comment.resolved.by);
    for (const r of entry.comment.reactions) for (const id of r.userIds) people.add(id);
    if (entry.comment.body) for (const id of parseMentions(entry.comment.body)) people.add(id);
  }
  if (extraText) for (const id of parseMentions(extraText)) people.add(id);
  return { people, tasks, columns };
}

/** The people, tasks and columns maps for a page: one batch of three reads. */
async function loadMaps(
  db: Db,
  scope: WorkspaceScope,
  { people, tasks, columns }: Refs,
): Promise<Pick<TimelinePage<unknown>, "people" | "tasks" | "columns">> {
  if (people.size === 0 && tasks.size === 0) return { people: {}, tasks: {}, columns: {} };
  const [peopleRows, taskRows, columnRows] = await db.batch([
    raw(
      db,
      sql`select u.id, u.name, u.image,
          (u.role = 'deployment_admin' or exists (select 1 from member m
            where m.organizationId = ${scope.workspaceId} and m.userId = u.id)) as in_workspace
        from "user" u where u.id in (select value from json_each(${JSON.stringify([...people])}))`,
    ),
    raw(
      db,
      sql`select t.id, t.number, t.title, p.key from task t join project p on p.id = t.project_id
        where t.workspace_id = ${scope.workspaceId}
          and t.id in (select value from json_each(${JSON.stringify([...tasks])}))`,
    ),
    raw(
      db,
      sql`select id, name from workflow_column
        where id in (select value from json_each(${JSON.stringify([...columns])}))`,
    ),
  ]);
  return {
    people: Object.fromEntries(
      (peopleRows?.rows ?? []).map((r) => [
        r.id as string,
        {
          id: r.id as string,
          name: r.name as string,
          image: (r.image as string | null) ?? null,
          inWorkspace: Boolean(r.in_workspace),
        },
      ]),
    ),
    tasks: Object.fromEntries(
      (taskRows?.rows ?? []).map((r) => [
        r.id as string,
        { ref: formatTaskRef(r.key as string, r.number as number), title: r.title as string },
      ]),
    ),
    columns: Object.fromEntries(
      (columnRows?.rows ?? []).map((r) => [r.id as string, { name: r.name as string }]),
    ),
  };
}

interface Refs {
  people: Set<string>;
  tasks: Set<string>;
  columns: Set<string>;
}

/** Every reference of a page's entries, merged. */
function collect(refsList: Refs[]): Refs {
  const all: Refs = { people: new Set(), tasks: new Set(), columns: new Set() };
  for (const refs of refsList) {
    for (const id of refs.people) all.people.add(id);
    for (const id of refs.tasks) all.tasks.add(id);
    for (const id of refs.columns) all.columns.add(id);
  }
  return all;
}

/**
 * One page of a task's timeline, newest first by the task's own `sequence` (research R2, R9).
 * NOT_FOUND for a task outside the workspace.
 */
export async function taskTimeline(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  cursor: string | undefined,
  filter: TimelineFilter,
  /** Feature 006 research R7: every entry from the newest down to this sequence, capped. */
  through?: number,
): Promise<TimelinePage<TimelineEntry>> {
  const db = getDb(d1);
  const after = decodeCursor(cursor);
  const before = typeof after?.[0] === "number" ? after[0] : null;
  const task = sql`(select t.id from task t join project p on p.id = t.project_id
    where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
      and t.number = ${ref.number})`;
  // Replies sit under their thread, so paging counts top-level entries only (feature 008 R6).
  const listed = sql`e.subject_type = 'task' and e.subject_id = ${task} and ${LISTED}
    and not (e.action = 'comment.created' and json_extract(e.changes, '$.parentId') is not null)
    and ${ONLY_COMMENTS(filter)} and (${before === null ? 1 : 0} or e.sequence < ${before ?? 0})`;
  // How many entries this page holds: a normal page, or down to `through` (at most the cap).
  const size =
    through === undefined
      ? sql`${TIMELINE_PAGE_SIZE}`
      : sql`max(${TIMELINE_PAGE_SIZE}, min(${TIMELINE_THROUGH_LIMIT}, (select count(*)
          from change_event e where ${listed} and e.sequence >= ${through})))`;
  const [found, page, sized] = await db.batch([
    raw(db, sql`select ${task} as id`),
    raw(
      db,
      sql`select ${ENTRY_SELECT} from change_event e ${COMMENT_JOIN(task)}
        where ${listed}
        order by e.sequence desc limit ${size} + 1`,
    ),
    raw(db, sql`select ${size} as size`),
  ]);
  const taskId = found?.rows[0]?.id as string | null | undefined;
  if (!taskId) throw new AppError("NOT_FOUND");
  const pageSize = Number(
    (sized?.rows[0] as { size: number } | undefined)?.size ?? TIMELINE_PAGE_SIZE,
  );
  const rows = (page?.rows ?? []) as unknown as EntryRow[];
  const items = rows.slice(0, pageSize).map((r) => toEntry(r, taskId));
  const replies = await loadReplies(db, taskId, items);
  const refs = collect([...items, ...replies].map((entry) => references(entry)));
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.sequence]) : null,
    ...(await loadMaps(db, scope, refs)),
  };
}

/**
 * The replies of a page's comments, one read (feature 008 research R6), put under their threads
 * oldest first. Nothing to read when the page has no comments.
 */
async function loadReplies(db: Db, taskId: string, items: TimelineEntry[]): Promise<ReplyEntry[]> {
  const threads = new Map<string, TimelineEntry>();
  for (const entry of items) if (entry.comment) threads.set(entry.comment.id, entry);
  if (threads.size === 0) return [];
  const rows = (
    await db.k.executeQuery(
      sql<EntryRow>`select ${ENTRY_SELECT} from change_event e
        join comment c on c.id = json_extract(e.changes, '$.commentId') and c.task_id = ${taskId}
        where e.subject_type = 'task' and e.subject_id = ${taskId}
          and e.action = 'comment.created'
          and c.parent_id in (select value from json_each(${JSON.stringify([...threads.keys()])}))
        order by e.sequence`.compile(db.k),
    )
  ).rows;
  const replies = rows.map((r) => toEntry(r, taskId));
  for (const thread of threads.values()) thread.replies = [];
  for (const reply of replies) {
    const parent = reply.comment?.parentId;
    if (parent) threads.get(parent)?.replies?.push(reply);
  }
  return replies;
}

interface ActivityRow extends EntryRow {
  task_id: string | null;
  task_number: number | null;
  task_title: string | null;
  project_key: string;
  excerpt: string | null;
}

/**
 * One page of a project's activity, newest first by `(created_at, id)` (research R9). Leaves out
 * deleted comments and the per-descendant archive and restore events, whose root's event says it.
 */
export async function projectActivity(
  d1: D1Database,
  scope: WorkspaceScope,
  projectKey: string,
  cursor: string | undefined,
  filter: TimelineFilter,
): Promise<TimelinePage<ActivityEntry>> {
  const db = getDb(d1);
  const key = projectKey.toUpperCase();
  const after = decodeCursor(cursor);
  const keyset =
    after === null
      ? sql`1`
      : sql`(e.created_at < ${after[0] ?? 0}
          or (e.created_at = ${after[0] ?? 0} and e.id < ${after[1] ?? ""}))`;
  const project = sql`(select p.id from project p
    where p.workspace_id = ${scope.workspaceId} and p.key = ${key})`;
  const [found, page] = await db.batch([
    raw(db, sql`select ${project} as id`),
    raw(
      db,
      sql`select e.id, e.sequence, e.created_at, e.action, e.actor_id, e.via, e.changes,
          t.id as task_id, t.number as task_number, t.title as task_title, ${key} as project_key,
          substr(c.body, 1, ${ACTIVITY_EXCERPT_LENGTH}) as excerpt
        from change_event e
        left join task t on e.subject_type = 'task' and t.id = e.subject_id
        left join comment c on e.action = 'comment.created'
          and c.id = json_extract(e.changes, '$.commentId') and c.task_id = t.id
        where e.project_id = ${project} and ${LISTED}
          and json_extract(e.changes, '$.archiveRootId') is null
          and not (e.action = 'comment.created' and c.body is null)
          and ${ONLY_COMMENTS(filter)} and ${keyset}
        order by e.created_at desc, e.id desc limit ${TIMELINE_PAGE_SIZE + 1}`,
    ),
  ]);
  if (!found?.rows[0]?.id) throw new AppError("NOT_FOUND");
  const rows = (page?.rows ?? []) as unknown as ActivityRow[];
  const items: ActivityEntry[] = rows.slice(0, TIMELINE_PAGE_SIZE).map((r) => ({
    ...toEntry({ ...r, c_id: null } as EntryRow, null),
    task:
      r.task_id === null
        ? null
        : {
            id: r.task_id,
            ref: formatTaskRef(r.project_key, r.task_number as number),
            title: r.task_title as string,
          },
    ...(r.excerpt !== null ? { excerpt: r.excerpt } : {}),
  }));
  const refs = collect(items.map((entry) => references(entry, entry.excerpt)));
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > TIMELINE_PAGE_SIZE && last ? encodeCursor([last.at, last.id]) : null,
    ...(await loadMaps(db, scope, refs)),
  };
}
