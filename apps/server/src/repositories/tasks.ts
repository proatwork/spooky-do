/**
 * Tasks (feature 003 data-model.md `task`, `task_assignee`). Every function takes a
 * WorkspaceScope and filters by its workspace (constitution VI). Writes are one atomic batch with
 * their change record (constitution IV), after at most one read for context (research R2).
 */
import {
  type ChangeVia,
  formatTaskRef,
  freshRanks,
  isDoneCategory,
  MAX_DEPTH,
  needsRenumbering,
  type ParsedQuery,
  type Priority,
  rankBetween,
  type StatusCategory,
} from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { newId } from "../lib/ids";
import { changeEventInsert, raw } from "./change-events";
import { type Db, getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import { matchingTaskIds, type SearchProblem } from "./search-compile";

/** Tasks per page of a column or list (contracts/http-api.md "Page"). */
export const PAGE_SIZE = 50;

export interface TaskAncestor {
  id: string;
  ref: string;
  number: number;
  title: string;
}

export interface TaskAssignee {
  userId: string;
  name: string;
  image: string | null;
  inWorkspace: boolean;
}

export interface Task {
  id: string;
  ref: string;
  number: number;
  projectId: string;
  title: string;
  description?: string;
  columnId: string;
  statusCategory: StatusCategory;
  rank: string;
  priority: Priority;
  dueDate: string | null;
  parentId: string | null;
  depth: number;
  ancestors: TaskAncestor[];
  progress: { done: number; total: number };
  assignees: TaskAssignee[];
  /** Live comments (feature 004 data-model.md `task.comment_count`). */
  commentCount: number;
  createdBy: string;
  createdAt: number;
  updatedBy: string;
  updatedAt: number;
  archivedAt: number | null;
  archivedBy: string | null;
  /** Feature 009: the task's labels; names and colours come from the workspace's label list. */
  labelIds: string[];
}

export interface TaskRow {
  id: string;
  project_key: string;
  number: number;
  project_id: string;
  title: string;
  description?: string;
  column_id: string;
  status_category: StatusCategory;
  rank: string;
  priority: Priority;
  due_date: string | null;
  parent_id: string | null;
  depth: number;
  descendant_count: number;
  descendant_done_count: number;
  comment_count: number;
  created_by: string;
  created_at: number;
  updated_by: string;
  updated_at: number;
  archived_at: number | null;
  archived_by: string | null;
  /** Feature 009: a JSON array of label IDs (research R1). */
  label_ids: string;
}

/** Columns every task response needs; `description` only when one task is opened. */
export const TASK_SELECT = sql`t.id, p.key as project_key, t.number, t.project_id, t.title,
  t.column_id, t.status_category, t.rank, t.priority, t.due_date, t.parent_id, t.depth,
  t.descendant_count, t.descendant_done_count, t.comment_count, t.created_by, t.created_at,
  t.updated_by, t.updated_at, t.archived_at, t.archived_by,
  (select json_group_array(tl.label_id) from task_label tl where tl.task_id = t.id) as label_ids`;

export function toTask(
  row: TaskRow,
  ancestors: TaskAncestor[] = [],
  assignees: TaskAssignee[] = [],
): Task {
  return {
    id: row.id,
    ref: formatTaskRef(row.project_key, row.number),
    number: row.number,
    projectId: row.project_id,
    title: row.title,
    ...(row.description !== undefined ? { description: row.description } : {}),
    columnId: row.column_id,
    statusCategory: row.status_category,
    rank: row.rank,
    priority: row.priority,
    dueDate: row.due_date,
    parentId: row.parent_id,
    depth: row.depth,
    ancestors,
    progress: { done: row.descendant_done_count, total: row.descendant_count },
    assignees,
    commentCount: row.comment_count,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    archivedBy: row.archived_by,
    labelIds: JSON.parse(row.label_ids ?? "[]") as string[],
  };
}

// ---------------------------------------------------------------------------------------------
// Ancestors and assignees for a set of tasks, each one query (constitution XII)

/**
 * The ancestor chains of the tasks `ids` selects, in one recursive query. Rows are
 * `(start_id, id, number, title, depth, key)`; sort by depth for top-down order.
 */
export function ancestorsQuery(db: Db, ids: ReturnType<typeof sql>): Compilable {
  return raw(
    db,
    sql`with recursive chain(start_id, id) as (
        select t.id, t.parent_id from task t where t.id in (${ids}) and t.parent_id is not null
        union all
        select chain.start_id, t.parent_id from chain join task t on t.id = chain.id
        where t.parent_id is not null
      )
      select chain.start_id, a.id, a.number, a.title, a.depth, p.key
      from chain join task a on a.id = chain.id join project p on p.id = a.project_id
      order by chain.start_id, a.depth`,
  );
}

/** Assignees of the tasks `ids` selects; `in_workspace` is still being a member (spec Edge Cases). */
export function assigneesQuery(db: Db, scope: WorkspaceScope, ids: ReturnType<typeof sql>) {
  return raw(
    db,
    sql`select a.task_id, u.id as user_id, u.name, u.image,
        (exists (select 1 from member m where m.organizationId = ${scope.workspaceId}
           and m.userId = u.id) or u.role = 'deployment_admin') as in_workspace
      from task_assignee a join "user" u on u.id = a.user_id
      where a.task_id in (${ids})
      order by a.assigned_at, u.name`,
  );
}

export function groupAncestors(rows: Record<string, unknown>[]): Map<string, TaskAncestor[]> {
  const out = new Map<string, TaskAncestor[]>();
  for (const r of rows) {
    const list = out.get(r.start_id as string) ?? [];
    list.push({
      id: r.id as string,
      number: r.number as number,
      title: r.title as string,
      ref: formatTaskRef(r.key as string, r.number as number),
    });
    out.set(r.start_id as string, list);
  }
  return out;
}

export function groupAssignees(rows: Record<string, unknown>[]): Map<string, TaskAssignee[]> {
  const out = new Map<string, TaskAssignee[]>();
  for (const r of rows) {
    const list = out.get(r.task_id as string) ?? [];
    list.push({
      userId: r.user_id as string,
      name: r.name as string,
      image: (r.image as string | null) ?? null,
      inWorkspace: Boolean(r.in_workspace),
    });
    out.set(r.task_id as string, list);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Progress counters on ancestors (research R6)

/**
 * Adds `count` and `done` to every ancestor of `taskId`'s parent chain, starting at `fromId`
 * (the parent). Runs only when `guard` holds, so a write that didn't happen changes nothing.
 */
export function ancestorCounters(
  db: Db,
  fromId: string | null,
  delta: { count: number; done: number },
  guard: ReturnType<typeof sql> = sql`1`,
): Compilable | null {
  if (!fromId || (delta.count === 0 && delta.done === 0)) return null;
  return raw(
    db,
    sql`with recursive chain(id) as (
        select ${fromId}
        union all
        select t.parent_id from task t join chain on t.id = chain.id where t.parent_id is not null
      )
      update task set descendant_count = descendant_count + ${delta.count},
        descendant_done_count = descendant_done_count + ${delta.done}
      where id in (select id from chain) and (${guard})`,
  );
}

// ---------------------------------------------------------------------------------------------
// Ranks

export interface Neighbours {
  before: string | null;
  after: string | null;
}

/** All of a column's live tasks, in order, for the rare renumbering (research R3). */
async function columnOrder(d1: D1Database, projectId: string, columnId: string, skipId?: string) {
  const rows = await getDb(d1)
    .k.selectFrom("task")
    .select(["id", "rank"])
    .where("project_id", "=", projectId)
    .where("column_id", "=", columnId)
    .where("archived_at", "is", null)
    .$if(skipId !== undefined, (q) => q.where("id", "!=", skipId as string))
    .orderBy("rank")
    .orderBy("id")
    .execute();
  return rows;
}

/**
 * A rank for a task placed between `neighbours` (refs' ranks) in a column. When no key fits
 * (equal neighbours) or keys grew too long, the whole column gets fresh keys: the returned
 * `renumber` statements rewrite the other tasks' ranks in the same batch.
 */
async function placeInColumn(
  d1: D1Database,
  db: Db,
  projectId: string,
  columnId: string,
  neighbours: Neighbours & { beforeId?: string | null },
  movingId?: string,
): Promise<{ rank: string; renumber: Compilable[] }> {
  const rank = rankBetween(neighbours.before, neighbours.after);
  if (!needsRenumbering(rank)) return { rank: rank as string, renumber: [] };
  const order = await columnOrder(d1, projectId, columnId, movingId);
  const index = neighbours.beforeId ? order.findIndex((t) => t.id === neighbours.beforeId) + 1 : 0;
  const ranks = freshRanks(order.length + 1);
  const renumber = order.map((t, i) =>
    db.k
      .updateTable("task")
      .set({ rank: ranks[i < index ? i : i + 1] as string })
      .where("id", "=", t.id),
  );
  return { rank: ranks[index] as string, renumber };
}

// ---------------------------------------------------------------------------------------------
// Create

/** Where a task created without neighbours goes in its column (feature 005 research R10). */
export const TASK_POSITIONS = ["top", "bottom"] as const;
export type TaskPosition = (typeof TASK_POSITIONS)[number];

export interface CreateTaskInput {
  title: string;
  columnId?: string | undefined;
  parentNumber?: number | undefined;
  beforeNumber?: number | undefined;
  afterNumber?: number | undefined;
  /** Feature 005 research R6: set in the same write as the task. */
  description?: string | undefined;
  priority?: Priority | undefined;
  dueDate?: string | null | undefined;
  assigneeIds?: string[] | undefined;
  /** `"bottom"` (the default) as in 003; neighbours, when given, win. */
  position?: TaskPosition | undefined;
}

/**
 * Whether a column can't take tasks in a project (feature 009 research R6): it's removed, or the
 * project is still moving its tasks out (`column_move`; a category re-count keeps them in).
 */
function removing(projectId: RawBuilder<unknown>, columnId: string | null) {
  return sql<0 | 1>`(${columnId} is not null and (exists (select 1 from workflow_column x
      where x.id = ${columnId} and x.removed_at is not null
        and x.template_id = (select template_id from project where id = ${projectId}))
    or exists (select 1 from column_move m where m.project_id = ${projectId}
      and m.from_column_id = ${columnId} and m.to_column_id != m.from_column_id)))`;
}

/**
 * Feature 009: the target column is still live with the category the write was worked out from.
 * An admin may remove or re-categorise it between the read and the write (research R8).
 */
function columnStillLive(columnId: string, category: StatusCategory) {
  return sql`exists (select 1 from workflow_column wc where wc.id = ${columnId}
    and wc.removed_at is null and wc.category = ${category})`;
}

/** Whether a refused write was refused because its column changed under it. */
async function columnGone(db: Db, columnId: string, category: StatusCategory): Promise<boolean> {
  const { rows } = await db.k.executeQuery(
    sql<{ live: number }>`select ${columnStillLive(columnId, category)} as live`.compile(db.k),
  );
  return Number(rows[0]?.live ?? 0) === 0;
}

interface CreateContext {
  project_id: string;
  project_key: string;
  project_archived_at: number | null;
  column_id: string | null;
  category: StatusCategory | null;
  /** Feature 009: the asked-for column is removed, or being emptied in this project. */
  column_removing: 0 | 1;
  last_rank: string | null;
  last_id: string | null;
  first_rank: string | null;
  before_rank: string | null;
  before_id: string | null;
  after_rank: string | null;
  parent_id: string | null;
  parent_depth: number | null;
  parent_archived_at: number | null;
  parent_ref_number: number | null;
  /** JSON array of the wanted assignees who are members or deployment admins (`setAssignees`). */
  eligible: string;
}

/**
 * Creates a task (spec FR-007) or a subtask (FR-013): numbered from the project's counter in the
 * same batch (research R4), ranked into its column, with ancestors' progress counters and the
 * change record. Depth and the parent's state are re-checked inside the write (research R5).
 * Feature 005 (research R6): its description, priority, due date and assignees are written in the
 * same batch and recorded in the one `task.created`; assignees must be eligible as for
 * `setAssignees`, checked in the context read.
 */
export async function createTask(
  d1: D1Database,
  scope: WorkspaceScope,
  projectKey: string,
  input: CreateTaskInput,
  via: ChangeVia,
): Promise<Task> {
  const db = getDb(d1);
  const assigneeIds = [...new Set(input.assigneeIds ?? [])];
  const wanted = JSON.stringify(assigneeIds);
  const ctx = (
    await db.k.executeQuery(
      sql<CreateContext>`select p.id as project_id, p.key as project_key,
          p.archived_at as project_archived_at,
          c.id as column_id, c.category, ${removing(sql`p.id`, input.columnId ?? null)}
            as column_removing,
          (select t.rank from task t where t.project_id = p.id and t.column_id = c.id
             and t.archived_at is null order by t.rank desc, t.id desc limit 1) as last_rank,
          (select t.id from task t where t.project_id = p.id and t.column_id = c.id
             and t.archived_at is null order by t.rank desc, t.id desc limit 1) as last_id,
          (select t.rank from task t where t.project_id = p.id and t.column_id = c.id
             and t.archived_at is null order by t.rank, t.id limit 1) as first_rank,
          (select json_group_array(u.id) from "user" u
             where u.id in (select value from json_each(${wanted}))
               and (u.role = 'deployment_admin' or exists (select 1 from member m
                 where m.organizationId = ${scope.workspaceId} and m.userId = u.id)))
            as eligible,
          bt.rank as before_rank, bt.id as before_id, at.rank as after_rank,
          pt.id as parent_id, pt.depth as parent_depth, pt.archived_at as parent_archived_at,
          pt.number as parent_ref_number
        from project p
        left join workflow_column c on c.template_id = p.template_id and c.removed_at is null
          and c.id = coalesce(${input.columnId ?? null},
            (select wc.id from workflow_column wc where wc.template_id = p.template_id
               and wc.removed_at is null order by wc.rank, wc.id limit 1))
        left join task bt on bt.project_id = p.id and bt.number = ${input.beforeNumber ?? null}
          and bt.archived_at is null
        left join task at on at.project_id = p.id and at.number = ${input.afterNumber ?? null}
          and at.archived_at is null
        left join task pt on pt.project_id = p.id and pt.number = ${input.parentNumber ?? null}
        where p.workspace_id = ${scope.workspaceId} and p.key = ${projectKey.toUpperCase()}`.compile(
        db.k,
      ),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  if (ctx.project_archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  if (ctx.column_removing === 1) throw new AppError("COLUMN_REMOVING");
  if (!ctx.column_id || !ctx.category) throw new AppError("VALIDATION_FAILED");
  if (input.parentNumber !== undefined) {
    const parentRef = formatTaskRef(ctx.project_key, input.parentNumber);
    if (!ctx.parent_id) throw new AppError("NOT_FOUND");
    if (ctx.parent_archived_at !== null) {
      throw new AppError("PARENT_ARCHIVED", { parentRef }, { parent: parentRef });
    }
    if ((ctx.parent_depth ?? 0) >= MAX_DEPTH) {
      throw new AppError("HIERARCHY_TOO_DEEP", { atRef: parentRef }, { task: parentRef });
    }
  }
  const eligible = new Set(JSON.parse(ctx.eligible) as string[]);
  const notMembers = assigneeIds.filter((userId) => !eligible.has(userId));
  if (notMembers.length > 0) throw new AppError("NOT_A_MEMBER", { userIds: notMembers });

  const neighbours =
    input.beforeNumber !== undefined || input.afterNumber !== undefined
      ? { before: ctx.before_rank, after: ctx.after_rank, beforeId: ctx.before_id }
      : input.position === "top"
        ? { before: null, after: ctx.first_rank, beforeId: null }
        : { before: ctx.last_rank, after: null, beforeId: ctx.last_id };
  const { rank, renumber } = await placeInColumn(d1, db, ctx.project_id, ctx.column_id, neighbours);

  const id = newId();
  const now = Date.now();
  const actor = scope.actor.userId;
  const parentId = ctx.parent_id;
  const done = isDoneCategory(ctx.category) ? 1 : 0;
  const inserted = sql`exists (select 1 from task where id = ${id})`;
  // Only what differs from a bare task is written to the record (data-model.md "Change records").
  const description = input.description ?? "";
  const priority = input.priority ?? "none";
  const dueDate = input.dueDate ?? null;
  const given = {
    ...(priority !== "none" ? { priority } : {}),
    ...(dueDate !== null ? { dueDate } : {}),
    ...(assigneeIds.length > 0 ? { assigneeIds } : {}),
    ...(description !== "" ? { descriptionSet: true } : {}),
  };
  const results = await db.batch([
    ...renumber,
    // The parent must still be live and shallow enough at write time (research R5).
    raw(
      db,
      sql`insert into task (id, workspace_id, project_id, number, title, description, column_id,
          status_category, rank, priority, due_date, parent_id, depth, created_by, updated_by,
          created_at, updated_at)
        select ${id}, p.workspace_id, p.id, p.next_task_number, ${input.title}, ${description},
          ${ctx.column_id}, ${ctx.category}, ${rank}, ${priority}, ${dueDate}, ${parentId},
          coalesce((select depth + 1 from task where id = ${parentId}), 1),
          ${actor}, ${actor}, ${now}, ${now}
        from project p
        where p.id = ${ctx.project_id} and p.archived_at is null
          and ${columnStillLive(ctx.column_id, ctx.category)}
          and (${parentId} is null or exists (select 1 from task pt where pt.id = ${parentId}
            and pt.archived_at is null and pt.depth < ${MAX_DEPTH}))`,
    ),
    raw(
      db,
      sql`update project set next_task_number = next_task_number + 1
        where id = ${ctx.project_id} and ${inserted}`,
    ),
    ...[ancestorCounters(db, parentId, { count: 1, done }, inserted)].filter(
      (q): q is Compilable => q !== null,
    ),
    ...(assigneeIds.length > 0
      ? [
          raw(
            db,
            sql`insert into task_assignee (task_id, user_id, assigned_by, assigned_at)
              select ${id}, value, ${actor}, ${now} from json_each(${wanted}) where ${inserted}`,
          ),
        ]
      : []),
    guardedChange(db, inserted, {
      workspaceId: scope.workspaceId,
      projectId: ctx.project_id,
      subject: { type: "task", id },
      action: "task.created",
      actorId: actor,
      via,
      // `depth` as the insert computes it, for `task.created` (feature 012 R13).
      changes: {
        title: input.title,
        columnId: ctx.column_id,
        parentId,
        depth: parentId ? (ctx.parent_depth ?? 0) + 1 : 1,
        rank,
        ...given,
      },
      at: now,
    }),
    raw(
      db,
      sql`select ${TASK_SELECT} from task t join project p on p.id = t.project_id
        where t.id = ${id}`,
    ),
    assigneesQuery(db, scope, sql`select ${id}`),
  ]);
  const row = results.at(-2)?.rows[0] as TaskRow | undefined;
  if (!row) {
    // The guard refused it: something changed since the read. Report what.
    if (await columnGone(db, ctx.column_id, ctx.category)) throw new AppError("COLUMN_REMOVING");
    if (parentId) {
      const parentRef = formatTaskRef(ctx.project_key, ctx.parent_ref_number as number);
      throw new AppError("PARENT_ARCHIVED", { parentRef }, { parent: parentRef });
    }
    throw new AppError("PROJECT_ARCHIVED");
  }
  return toTask(row, [], groupAssignees(results.at(-1)?.rows ?? []).get(id) ?? []);
}

/** A change record written only when `guard` holds, i.e. when its change happened. */
export function guardedChange(
  db: Db,
  guard: ReturnType<typeof sql>,
  input: Parameters<typeof changeEventInsert>[1],
): Compilable {
  return changeEventInsert(db, input, guard);
}

// ---------------------------------------------------------------------------------------------
// Move (column or position)

interface MoveContext {
  id: string;
  project_id: string;
  project_key: string;
  project_archived_at: number | null;
  parent_id: string | null;
  from_column: string;
  from_category: StatusCategory;
  to_column: string | null;
  to_category: StatusCategory | null;
  /** Feature 009: the target is removed, or being emptied in this project. */
  to_removing: 0 | 1;
  before_rank: string | null;
  before_id: string | null;
  after_rank: string | null;
  last_rank: string | null;
  last_id: string | null;
  archived_at: number | null;
}

/**
 * Moves a task to a column and a position between two neighbours (spec FR-011): one row, plus
 * ancestors' progress when it changes done-ness (research R6).
 */
export async function moveTask(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  to: { columnId: string; beforeNumber?: number | undefined; afterNumber?: number | undefined },
  via: ChangeVia,
  attempt = 0,
): Promise<Task> {
  const db = getDb(d1);
  const ctx = (
    await db.k.executeQuery(
      sql<MoveContext>`select t.id, t.project_id, p.key as project_key,
          p.archived_at as project_archived_at, t.parent_id, t.archived_at,
          t.column_id as from_column, t.status_category as from_category,
          c.id as to_column, c.category as to_category,
          ${removing(sql`p.id`, to.columnId)} as to_removing,
          bt.rank as before_rank, bt.id as before_id, at.rank as after_rank,
          (select x.rank from task x where x.project_id = p.id and x.column_id = c.id
             and x.archived_at is null and x.id != t.id order by x.rank desc, x.id desc limit 1)
            as last_rank,
          (select x.id from task x where x.project_id = p.id and x.column_id = c.id
             and x.archived_at is null and x.id != t.id order by x.rank desc, x.id desc limit 1)
            as last_id
        from task t join project p on p.id = t.project_id
        left join workflow_column c on c.template_id = p.template_id and c.removed_at is null
          and c.id = ${to.columnId}
        left join task bt on bt.project_id = p.id and bt.number = ${to.beforeNumber ?? null}
          and bt.archived_at is null and bt.id != t.id
        left join task at on at.project_id = p.id and at.number = ${to.afterNumber ?? null}
          and at.archived_at is null and at.id != t.id
        where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
          and t.number = ${ref.number}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  if (ctx.project_archived_at !== null || ctx.archived_at !== null) {
    throw new AppError("PROJECT_ARCHIVED");
  }
  if (ctx.to_removing === 1) throw new AppError("COLUMN_REMOVING");
  if (!ctx.to_column || !ctx.to_category) throw new AppError("VALIDATION_FAILED");

  // No neighbours given (e.g. a status change from the task detail): to the column's end.
  const placed =
    to.beforeNumber !== undefined || to.afterNumber !== undefined
      ? { before: ctx.before_rank, after: ctx.after_rank, beforeId: ctx.before_id }
      : { before: ctx.last_rank, after: null, beforeId: ctx.last_id };
  const { rank, renumber } = await placeInColumn(
    d1,
    db,
    ctx.project_id,
    ctx.to_column,
    placed,
    ctx.id,
  );
  const now = Date.now();
  const doneDelta =
    (isDoneCategory(ctx.to_category) ? 1 : 0) - (isDoneCategory(ctx.from_category) ? 1 : 0);
  const moved = sql`exists (select 1 from task where id = ${ctx.id} and rank = ${rank}
    and column_id = ${ctx.to_column} and updated_at = ${now})`;
  const results = await db.batch([
    ...renumber,
    raw(
      db,
      // Only from the column and parent the progress change was worked out from: a concurrent
      // move or re-parent makes this change nothing, and the move is tried again below.
      sql`update task set column_id = ${ctx.to_column}, status_category = ${ctx.to_category},
          rank = ${rank}, updated_by = ${scope.actor.userId}, updated_at = ${now}
        where id = ${ctx.id} and archived_at is null and column_id = ${ctx.from_column}
          and status_category = ${ctx.from_category} and parent_id is ${ctx.parent_id}
          and ${columnStillLive(ctx.to_column, ctx.to_category)}
          and exists (select 1 from project where id = ${ctx.project_id} and archived_at is null)`,
    ),
    ...[ancestorCounters(db, ctx.parent_id, { count: 0, done: doneDelta }, moved)].filter(
      (q): q is Compilable => q !== null,
    ),
    guardedChange(db, moved, {
      workspaceId: scope.workspaceId,
      projectId: ctx.project_id,
      subject: { type: "task", id: ctx.id },
      action: "task.moved",
      actorId: scope.actor.userId,
      via,
      // `fromColumnId` lets the timeline say where it came from (feature 004 R3).
      // Categories too (feature 011 research R7): plugins learn of completions without a lookup
      // that a later re-categorisation could change.
      changes: {
        columnId: ctx.to_column,
        rank,
        fromColumnId: ctx.from_column,
        category: ctx.to_category,
        fromCategory: ctx.from_category,
      },
      at: now,
    }),
    raw(
      db,
      sql`select ${TASK_SELECT} from task t join project p on p.id = t.project_id
        where t.id = ${ctx.id}`,
    ),
  ]);
  if ((results[renumber.length]?.changes ?? 0) === 0) {
    // Lost a race: read again, which reports an archive, or move from where the task is now.
    if (attempt > 0) throw new AppError("INTERNAL_ERROR");
    return moveTask(d1, scope, ref, to, via, attempt + 1);
  }
  const row = results.at(-1)?.rows[0] as TaskRow | undefined;
  if (!row) throw new AppError("NOT_FOUND");
  return toTask(row);
}

// ---------------------------------------------------------------------------------------------
// Pages

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export function encodeCursor(parts: (string | number)[]): string {
  return btoa(JSON.stringify(parts));
}

export function decodeCursor(cursor: string | undefined): (string | number)[] | null {
  if (!cursor) return null;
  try {
    const parts = JSON.parse(atob(cursor));
    return Array.isArray(parts) ? parts : null;
  } catch {
    return null;
  }
}

/**
 * Assembles a page: the page query, plus its tasks' assignees and ancestors, in one batch, so a
 * page costs one query (contracts budget 3 with the session and access checks).
 */
export async function loadPage(
  d1: D1Database,
  scope: WorkspaceScope,
  pageSql: ReturnType<typeof sql>,
  pageIds: ReturnType<typeof sql>,
  extra: Compilable[] = [],
): Promise<{
  rows: TaskRow[];
  ancestors: Map<string, TaskAncestor[]>;
  assignees: Map<string, TaskAssignee[]>;
  extra: Record<string, unknown>[][];
}> {
  const db = getDb(d1);
  const results = await db.batch([
    raw(db, pageSql),
    assigneesQuery(db, scope, pageIds),
    ancestorsQuery(db, pageIds),
    ...extra,
  ]);
  return {
    rows: (results[0]?.rows ?? []) as unknown as TaskRow[],
    assignees: groupAssignees(results[1]?.rows ?? []),
    ancestors: groupAncestors(results[2]?.rows ?? []),
    extra: results.slice(3).map((r) => r.rows),
  };
}

/**
 * One page of a board column, ordered by `(rank, id)` (research R10). Top-level tasks only unless
 * the project shows subtasks on the board (spec FR-021). NOT_FOUND for an unknown project or a
 * column outside its template. A first page (no cursor) also carries the column's `total` under
 * the same filter, counted in the same batch over `task_board_idx` (feature 005 research R7).
 */
export async function columnPage(
  d1: D1Database,
  scope: WorkspaceScope,
  projectKey: string,
  columnId: string,
  cursor: string | undefined,
  search?: { query: ParsedQuery; timeZone: string; now: number },
): Promise<Page<Task> & { total?: number; problems?: SearchProblem[] }> {
  const after = decodeCursor(cursor);
  const key = projectKey.toUpperCase();
  // Feature 010 research R8: a filtered board shows only matching tasks, in board order.
  const matching = search
    ? matchingTaskIds(
        search.query,
        { kind: "project", workspaceId: scope.workspaceId, key },
        scope.actor.userId,
        search.timeZone,
        search.now,
      )
    : null;
  const onBoard = sql`from task t join project p on p.id = t.project_id
    where p.workspace_id = ${scope.workspaceId} and p.key = ${key} and t.column_id = ${columnId}
      and t.archived_at is null and (p.show_subtasks_on_board = 1 or t.depth = 1)
      and (${matching ? 0 : 1} or t.id in (${matching?.ids ?? sql`select null`}))`;
  const filter = sql`${onBoard}
      and (${after === null ? 1 : 0} or t.rank > ${after?.[0] ?? ""}
        or (t.rank = ${after?.[0] ?? ""} and t.id > ${after?.[1] ?? ""}))`;
  const page = sql`select ${TASK_SELECT} ${filter} order by t.rank, t.id limit ${PAGE_SIZE + 1}`;
  const ids = sql`select t.id ${filter} order by t.rank, t.id limit ${PAGE_SIZE + 1}`;
  const db = getDb(d1);
  const check = raw(
    db,
    // A live column, or one being emptied in this project (feature 009 research R6).
    sql`select c.id from project p join workflow_column c on c.id = ${columnId}
        and ((c.template_id = p.template_id and c.removed_at is null) or exists (
          select 1 from column_move m where m.project_id = p.id and m.from_column_id = c.id))
      where p.workspace_id = ${scope.workspaceId} and p.key = ${key}`,
  );
  const count = raw(db, after === null ? sql`select count(*) as n ${onBoard}` : sql`select 0 as n`);
  const valueChecks = raw(db, matching?.checks.sql ?? sql`select 1 as none`);
  const loaded = await loadPage(d1, scope, page, ids, [check, count, valueChecks]);
  if ((loaded.extra[0] ?? []).length === 0) throw new AppError("NOT_FOUND");
  const result = toPage(loaded, (row) => [row.rank, row.id]);
  const problems = matching
    ? { problems: [...matching.problems, ...matching.checks.read(loaded.extra[2]?.[0])] }
    : {};
  return after === null
    ? { ...result, total: Number(loaded.extra[1]?.[0]?.n ?? 0), ...problems }
    : { ...result, ...problems };
}

export function toPage(
  loaded: Awaited<ReturnType<typeof loadPage>>,
  cursorOf: (row: TaskRow) => (string | number)[],
): Page<Task> {
  const more = loaded.rows.length > PAGE_SIZE;
  const rows = loaded.rows.slice(0, PAGE_SIZE);
  const last = rows.at(-1);
  return {
    items: rows.map((r) =>
      toTask(r, loaded.ancestors.get(r.id) ?? [], loaded.assignees.get(r.id) ?? []),
    ),
    nextCursor: more && last ? encodeCursor(cursorOf(last)) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// One task: get, patch, assignees (feature 003 User Story 2)

/** The task's row, description included, with its ancestors and assignees: one batch. */
export async function getTask(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
): Promise<Task & { projectArchivedAt: number | null; following: boolean }> {
  const db = getDb(d1);
  const where = sql`from task t join project p on p.id = t.project_id
    where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key} and t.number = ${ref.number}`;
  const results = await db.batch([
    raw(
      db,
      // `following` for the caller (feature 006 research R11), in the same query.
      sql`select ${TASK_SELECT}, t.description, p.archived_at as project_archived_at,
        exists (select 1 from task_follow f where f.task_id = t.id
          and f.user_id = ${scope.actor.userId} and f.state = 'following') as following ${where}`,
    ),
    assigneesQuery(db, scope, sql`select t.id ${where}`),
    ancestorsQuery(db, sql`select t.id ${where}`),
  ]);
  const row = results[0]?.rows[0] as
    | (TaskRow & { project_archived_at: number | null; following: number })
    | undefined;
  if (!row) throw new AppError("NOT_FOUND");
  const assignees = groupAssignees(results[1]?.rows ?? []).get(row.id) ?? [];
  const ancestors = groupAncestors(results[2]?.rows ?? []).get(row.id) ?? [];
  return {
    ...toTask(row, ancestors, assignees),
    projectArchivedAt: row.project_archived_at,
    following: row.following === 1,
  };
}

/** Refuses writes to an archived task or project (spec FR-029). */
export function assertWritable(task: {
  archivedAt: number | null;
  projectArchivedAt: number | null;
}) {
  if (task.projectArchivedAt !== null || task.archivedAt !== null) {
    throw new AppError("PROJECT_ARCHIVED");
  }
}

/** The write guard every single-task edit shares: the task and its project are still live. */
export function liveTask(id: string) {
  return sql<boolean>`exists (select 1 from task t join project p on p.id = t.project_id
    where t.id = ${id} and t.archived_at is null and p.archived_at is null)`;
}

/** The task as it is after a write, in the same batch (one query). */
export function readBack(db: Db, scope: WorkspaceScope, id: string): Compilable[] {
  const ids = sql`select ${id}`;
  return [
    raw(
      db,
      sql`select ${TASK_SELECT}, t.description from task t join project p on p.id = t.project_id
        where t.id = ${id}`,
    ),
    assigneesQuery(db, scope, ids),
    ancestorsQuery(db, ids),
  ];
}

export function fromReadBack(results: { rows: Record<string, unknown>[] }[]): Task {
  const [row, assignees, ancestors] = results.slice(-3) as [
    { rows: Record<string, unknown>[] },
    { rows: Record<string, unknown>[] },
    { rows: Record<string, unknown>[] },
  ];
  const task = row.rows[0] as unknown as TaskRow;
  return toTask(
    task,
    groupAncestors(ancestors.rows).get(task.id) ?? [],
    groupAssignees(assignees.rows).get(task.id) ?? [],
  );
}

export interface TaskPatch {
  title?: string | undefined;
  description?: string | undefined;
  priority?: Priority | undefined;
  dueDate?: string | null | undefined;
}

/**
 * Edits a task's fields in place (spec FR-009): one guarded update, its change record with the
 * changed fields only (the description as a flag, to keep the record small), and the result.
 */
export async function patchTask(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  patch: TaskPatch,
  via: ChangeVia,
): Promise<Task> {
  const current = await getTaskContext(d1, scope, ref);
  assertWritable(current);
  const set: Record<string, string | null> = {};
  const changes: Record<string, unknown> = {};
  if (patch.title !== undefined && patch.title !== current.title) {
    set.title = patch.title;
    changes.title = patch.title;
    // The old title, for "renamed this from … to …" (feature 004 R3).
    changes.fromTitle = current.title;
  }
  if (patch.description !== undefined && patch.description !== current.description) {
    set.description = patch.description;
    changes.descriptionChanged = true;
  }
  if (patch.priority !== undefined && patch.priority !== current.priority) {
    set.priority = patch.priority;
    changes.priority = patch.priority;
    // The old priority, for `task.priority_changed` (feature 012 R13).
    changes.fromPriority = current.priority;
  }
  if (patch.dueDate !== undefined && patch.dueDate !== current.due_date) {
    set.due_date = patch.dueDate;
    changes.dueDate = patch.dueDate;
  }
  const db = getDb(d1);
  if (Object.keys(set).length === 0) {
    return fromReadBack(await db.batch(readBack(db, scope, current.id)));
  }
  const now = Date.now();
  const results = await db.batch([
    db.k
      .updateTable("task")
      .set({ ...set, updated_by: scope.actor.userId, updated_at: now })
      .where("id", "=", current.id)
      .where(liveTask(current.id)),
    guardedChange(
      db,
      sql`exists (select 1 from task where id = ${current.id} and updated_at = ${now})`,
      {
        workspaceId: scope.workspaceId,
        projectId: current.project_id,
        subject: { type: "task", id: current.id },
        action: "task.updated",
        actorId: scope.actor.userId,
        via,
        changes,
        at: now,
      },
    ),
    ...readBack(db, scope, current.id),
  ]);
  if (results[0]?.changes === 0) throw new AppError("PROJECT_ARCHIVED");
  return fromReadBack(results);
}

interface TaskContext {
  id: string;
  project_id: string;
  title: string;
  description: string;
  priority: Priority;
  due_date: string | null;
  parent_id: string | null;
  depth: number;
  archivedAt: number | null;
  projectArchivedAt: number | null;
}

/** The fields a write needs to know about the task it changes: one query. */
async function getTaskContext(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
): Promise<TaskContext> {
  const row = await getDb(d1)
    .k.selectFrom("task as t")
    .innerJoin("project as p", "p.id", "t.project_id")
    .select([
      "t.id",
      "t.project_id",
      "t.title",
      "t.description",
      "t.priority",
      "t.due_date",
      "t.parent_id",
      "t.depth",
      "t.archived_at as archivedAt",
      "p.archived_at as projectArchivedAt",
    ])
    .where("t.workspace_id", "=", scope.workspaceId)
    .where("p.key", "=", ref.key)
    .where("t.number", "=", ref.number)
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row as TaskContext;
}

/**
 * Replaces a task's assignees (spec FR-008). People already assigned stay even if they've left the
 * workspace (spec Edge Cases); anyone newly added must be a member or a deployment admin.
 */
export async function setAssignees(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  userIds: string[],
  via: ChangeVia,
): Promise<Task> {
  const db = getDb(d1);
  const wanted = [...new Set(userIds)];
  const [ctxRows, currentRows, eligibleRows] = await db.batch([
    db.k
      .selectFrom("task as t")
      .innerJoin("project as p", "p.id", "t.project_id")
      .select(["t.id", "t.project_id", "t.archived_at", "p.archived_at as project_archived_at"])
      .where("t.workspace_id", "=", scope.workspaceId)
      .where("p.key", "=", ref.key)
      .where("t.number", "=", ref.number),
    raw(
      db,
      sql`select a.user_id from task_assignee a join task t on t.id = a.task_id
        join project p on p.id = t.project_id
        where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
          and t.number = ${ref.number}`,
    ),
    raw(
      db,
      sql`select u.id from "user" u where u.id in (select value from json_each(${JSON.stringify(wanted)}))
        and (u.role = 'deployment_admin' or exists (select 1 from member m
          where m.organizationId = ${scope.workspaceId} and m.userId = u.id))`,
    ),
  ]);
  const ctx = ctxRows?.rows[0] as
    | {
        id: string;
        project_id: string;
        archived_at: number | null;
        project_archived_at: number | null;
      }
    | undefined;
  if (!ctx) throw new AppError("NOT_FOUND");
  assertWritable({ archivedAt: ctx.archived_at, projectArchivedAt: ctx.project_archived_at });
  const current = new Set((currentRows?.rows ?? []).map((r) => r.user_id as string));
  const eligible = new Set((eligibleRows?.rows ?? []).map((r) => r.id as string));
  const added = wanted.filter((id) => !current.has(id));
  const notMembers = added.filter((id) => !eligible.has(id));
  if (notMembers.length > 0) throw new AppError("NOT_A_MEMBER", { userIds: notMembers });
  const removed = [...current].filter((id) => !wanted.includes(id));
  if (added.length === 0 && removed.length === 0) {
    return fromReadBack(await db.batch(readBack(db, scope, ctx.id)));
  }
  const now = Date.now();
  const live = liveTask(ctx.id);
  const results = await db.batch([
    ...(removed.length > 0
      ? [
          db.k
            .deleteFrom("task_assignee")
            .where("task_id", "=", ctx.id)
            .where("user_id", "in", removed)
            .where(live),
        ]
      : []),
    ...added.map((userId) =>
      raw(
        db,
        sql`insert or ignore into task_assignee (task_id, user_id, assigned_by, assigned_at)
          select ${ctx.id}, ${userId}, ${scope.actor.userId}, ${now} where ${live}`,
      ),
    ),
    raw(
      db,
      sql`update task set updated_by = ${scope.actor.userId}, updated_at = ${now}
        where id = ${ctx.id} and ${live}`,
    ),
    guardedChange(
      db,
      sql`exists (select 1 from task where id = ${ctx.id} and updated_at = ${now})`,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.id },
        action: "task.assignees_changed",
        actorId: scope.actor.userId,
        via,
        changes: { added, removed },
        at: now,
      },
    ),
    ...readBack(db, scope, ctx.id),
  ]);
  return fromReadBack(results);
}

// ---------------------------------------------------------------------------------------------
// The list view: one parent's children, sorted among themselves (spec FR-020, FR-022)

export const LIST_SORTS = ["number", "title", "status", "priority", "dueDate"] as const;
export type ListSort = (typeof LIST_SORTS)[number];

/** Each sort as an SQL expression with no nulls, so keyset paging stays exact. */
const SORT_EXPRESSION: Record<ListSort, RawBuilder<unknown>> = {
  number: sql`t.number`,
  title: sql`lower(t.title)`,
  status: sql`(select c.rank from workflow_column c where c.id = t.column_id)`,
  priority: sql`case t.priority when 'urgent' then 4 when 'high' then 3 when 'medium' then 2
    when 'low' then 1 else 0 end`,
  dueDate: sql`coalesce(t.due_date, '9999-12-31')`,
};

/**
 * A page of `parentNumber`'s children (or the top-level tasks when null), sorted by `sort` and
 * then by number (spec FR-022: siblings sorted within their parent). One batch.
 */
export async function childrenPage(
  d1: D1Database,
  scope: WorkspaceScope,
  projectKey: string,
  parentNumber: number | null,
  sort: ListSort,
  order: "asc" | "desc",
  cursor: string | undefined,
): Promise<Page<Task>> {
  const key = projectKey.toUpperCase();
  const after = decodeCursor(cursor);
  const expr = SORT_EXPRESSION[sort];
  const cmp = order === "asc" ? sql`>` : sql`<`;
  const dir = order === "asc" ? sql`asc` : sql`desc`;
  const parent =
    parentNumber === null
      ? sql`t.parent_id is null`
      : sql`t.parent_id = (select x.id from task x where x.project_id = p.id
          and x.number = ${parentNumber})`;
  const keyset =
    after === null
      ? sql`1`
      : sql`(${expr} ${cmp} ${after[0] ?? null} or (${expr} = ${after[0] ?? null}
          and t.number ${cmp} ${after[1] ?? 0}))`;
  const filter = sql`from task t join project p on p.id = t.project_id
    where p.workspace_id = ${scope.workspaceId} and p.key = ${key} and t.archived_at is null
      and ${parent} and ${keyset}`;
  const orderBy = sql`order by ${expr} ${dir}, t.number ${dir} limit ${PAGE_SIZE + 1}`;
  const db = getDb(d1);
  const check = raw(
    db,
    sql`select p.id from project p where p.workspace_id = ${scope.workspaceId} and p.key = ${key}`,
  );
  const loaded = await loadPage(
    d1,
    scope,
    sql`select ${TASK_SELECT}, ${expr} as sort_value ${filter} ${orderBy}`,
    sql`select t.id ${filter} ${orderBy}`,
    [check],
  );
  if ((loaded.extra[0] ?? []).length === 0) throw new AppError("NOT_FOUND");
  return toPage(loaded, (row) => [
    (row as TaskRow & { sort_value: string | number }).sort_value,
    row.number,
  ]);
}

// ---------------------------------------------------------------------------------------------
// The project's archive (spec FR-026)

export interface ArchiveItem {
  task: Task;
  archivedByName: string | null;
  archivedSubtaskCount: number;
}

/** Archive roots, newest first, with who archived them and how many subtasks went too. */
export async function archivePage(
  d1: D1Database,
  scope: WorkspaceScope,
  projectKey: string,
  cursor: string | undefined,
): Promise<Page<ArchiveItem>> {
  const key = projectKey.toUpperCase();
  const after = decodeCursor(cursor);
  const filter = sql`from task t join project p on p.id = t.project_id
    where p.workspace_id = ${scope.workspaceId} and p.key = ${key}
      and t.archived_at is not null and t.archive_root_id = t.id
      and (${after === null ? 1 : 0} or t.archived_at < ${after?.[0] ?? 0}
        or (t.archived_at = ${after?.[0] ?? 0} and t.id < ${after?.[1] ?? ""}))`;
  const orderBy = sql`order by t.archived_at desc, t.id desc limit ${PAGE_SIZE + 1}`;
  const db = getDb(d1);
  const loaded = await loadPage(
    d1,
    scope,
    sql`select ${TASK_SELECT}, (select u.name from "user" u where u.id = t.archived_by)
        as archived_by_name,
      (select count(*) - 1 from task s where s.archive_root_id = t.id) as archived_subtask_count
      ${filter} ${orderBy}`,
    sql`select t.id ${filter} ${orderBy}`,
    [
      raw(
        db,
        sql`select p.id from project p where p.workspace_id = ${scope.workspaceId} and p.key = ${key}`,
      ),
    ],
  );
  if ((loaded.extra[0] ?? []).length === 0) throw new AppError("NOT_FOUND");
  const page = toPage(loaded, (row) => [row.archived_at as number, row.id]);
  const extra = new Map(
    loaded.rows.map((r) => {
      const x = r as TaskRow & { archived_by_name: string | null; archived_subtask_count: number };
      return [x.id, { name: x.archived_by_name, count: Number(x.archived_subtask_count) }];
    }),
  );
  return {
    items: page.items.map((task) => ({
      task,
      archivedByName: extra.get(task.id)?.name ?? null,
      archivedSubtaskCount: extra.get(task.id)?.count ?? 0,
    })),
    nextCursor: page.nextCursor,
  };
}
