/**
 * Task hierarchy writes (feature 003 research R5 and R6; constitution XII). The rules (no cycle,
 * at most 5 levels, same project, live parent) are checked again inside each write, against the
 * rows as they are at that moment, so two concurrent moves can't together break them.
 */
import {
  type ChangeVia,
  formatTaskRef,
  isDoneCategory,
  MAX_DEPTH,
  type StatusCategory,
} from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { changeEventsForTasks, raw } from "./change-events";
import { type Db, getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import { guardedChange, TASK_SELECT, type Task, type TaskRow, toTask } from "./tasks";

/** The IDs of `taskId`'s descendants, at any depth (one recursive query). */
export function subtreeIds(taskId: string | RawBuilder<unknown>): RawBuilder<unknown> {
  return sql`with recursive sub(id) as (
      select id from task where parent_id = ${taskId}
      union all
      select t.id from task t join sub on t.parent_id = sub.id
    ) select id from sub`;
}

/** The IDs of the chain from `fromId` up to the top-level task, `fromId` included. */
export function chainIds(fromId: string | null | RawBuilder<unknown>): RawBuilder<unknown> {
  return sql`with recursive chain(id) as (
      select ${fromId}
      union all
      select t.parent_id from task t join chain on t.id = chain.id where t.parent_id is not null
    ) select id from chain where id is not null`;
}

/**
 * Adds to the progress counters of every task in `fromId`'s chain. The deltas are SQL, so they
 * can read the moving subtree's own counters at write time instead of a stale read.
 */
export function chainCounters(
  db: Db,
  fromId: string | null,
  count: RawBuilder<unknown>,
  done: RawBuilder<unknown>,
  guard: RawBuilder<unknown>,
): Compilable | null {
  if (!fromId) return null;
  return raw(
    db,
    sql`update task set descendant_count = descendant_count + (${count}),
        descendant_done_count = descendant_done_count + (${done})
      where id in (${chainIds(fromId)}) and (${guard})`,
  );
}

interface ReparentContext {
  id: string;
  project_id: string;
  project_key: string;
  project_archived_at: number | null;
  archived_at: number | null;
  parent_id: string | null;
  depth: number;
  status_category: StatusCategory;
  height: number;
  new_parent_id: string | null;
  new_parent_depth: number | null;
  new_parent_archived_at: number | null;
  new_parent_in_subtree: number;
}

/**
 * Moves a task, with its whole subtree, under another task of the same project or to the top
 * level (spec FR-018). Refuses cycles and anything past 5 levels with a message that says why
 * (FR-014, FR-015), updates the subtree's depths and both chains' progress, and records
 * `task.reparented` (constitution XII).
 */
export async function reparentTask(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  parentNumber: number | null,
  via: ChangeVia,
  attempt = 0,
): Promise<Task> {
  const db = getDb(d1);
  const ctx = (
    await db.k.executeQuery(
      sql<ReparentContext>`select t.id, t.project_id, p.key as project_key,
          p.archived_at as project_archived_at, t.archived_at, t.parent_id, t.depth,
          t.status_category,
          coalesce((select max(d.depth) from task d where d.id in (${subtreeIds(sql`t.id`)})),
            t.depth) - t.depth as height,
          np.id as new_parent_id, np.depth as new_parent_depth,
          np.archived_at as new_parent_archived_at,
          (np.id is not null and (np.id = t.id or np.id in (${subtreeIds(sql`t.id`)})))
            as new_parent_in_subtree
        from task t join project p on p.id = t.project_id
        left join task np on np.project_id = t.project_id and np.number = ${parentNumber}
        where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
          and t.number = ${ref.number}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  if (ctx.project_archived_at !== null || ctx.archived_at !== null) {
    throw new AppError("PROJECT_ARCHIVED");
  }
  const parentRef = parentNumber === null ? null : formatTaskRef(ctx.project_key, parentNumber);
  if (parentNumber !== null) {
    if (!ctx.new_parent_id) throw new AppError("NOT_FOUND");
    if (ctx.new_parent_in_subtree) throw new AppError("HIERARCHY_CYCLE");
    if (ctx.new_parent_archived_at !== null) {
      throw new AppError("PARENT_ARCHIVED", { parentRef }, { parent: parentRef });
    }
    if ((ctx.new_parent_depth ?? 0) + 1 + ctx.height > MAX_DEPTH) {
      throw new AppError("HIERARCHY_TOO_DEEP", { atRef: parentRef }, { task: parentRef });
    }
  }
  const newParentId = ctx.new_parent_id;
  if (newParentId === ctx.parent_id) return readTask(db, ctx.id);

  const now = Date.now();
  const self = sql`(select t.id from task t where t.id = ${ctx.id})`;
  // The rules, re-checked against the rows as they are when the batch runs (research R5).
  const allowed = sql`exists (select 1 from task t join project p on p.id = t.project_id
      where t.id = ${ctx.id} and t.archived_at is null and p.archived_at is null
        and t.parent_id is ${ctx.parent_id} and t.status_category = ${ctx.status_category})
    and (${newParentId} is null or exists (select 1 from task np where np.id = ${newParentId}
      and np.project_id = ${ctx.project_id} and np.archived_at is null
      and np.id != ${ctx.id} and np.id not in (${subtreeIds(self)})
      and np.depth + 1 + (coalesce((select max(d.depth) from task d
        where d.id in (${subtreeIds(self)})),
        (select depth from task where id = ${ctx.id})) - (
        select depth from task where id = ${ctx.id})) <= ${MAX_DEPTH}))`;
  const moved = sql`exists (select 1 from task where id = ${ctx.id} and parent_id is ${newParentId}
    and updated_at = ${now})`;
  const ownDone = isDoneCategory(ctx.status_category) ? 1 : 0;
  // The subtree's live counters at write time: itself plus its descendants.
  const count = sql`(select descendant_count + 1 from task where id = ${ctx.id})`;
  const done = sql`(select descendant_done_count + ${ownDone} from task where id = ${ctx.id})`;
  const newDepth = sql`coalesce((select depth + 1 from task where id = ${newParentId}), 1)`;

  const statements = [
    // Old chain first: the guard still sees the tree as it was.
    chainCounters(db, ctx.parent_id, sql`-${count}`, sql`-${done}`, allowed),
    raw(
      db,
      sql`update task set parent_id = ${newParentId}, depth = ${newDepth},
          updated_by = ${scope.actor.userId}, updated_at = ${now}
        where id = ${ctx.id} and (${allowed})`,
    ),
    // Descendants' depths, recomputed absolutely from the task's new depth, so a stale read
    // can't shift them wrongly.
    raw(
      db,
      sql`with recursive sub(id, d) as (
          select id, (select depth from task where id = ${ctx.id}) + 1 from task
            where parent_id = ${ctx.id}
          union all
          select t.id, sub.d + 1 from task t join sub on t.parent_id = sub.id
        )
        update task set depth = (select d from sub where sub.id = task.id)
        where id in (select id from sub) and (${moved})`,
    ),
    chainCounters(db, newParentId, count, done, moved),
    guardedChange(db, moved, {
      workspaceId: scope.workspaceId,
      projectId: ctx.project_id,
      subject: { type: "task", id: ctx.id },
      action: "task.reparented",
      actorId: scope.actor.userId,
      via,
      changes: { parentId: newParentId, fromParentId: ctx.parent_id },
      at: now,
    }),
  ].filter((q): q is Compilable => q !== null);
  const results = await db.batch(statements);
  const updated = results[ctx.parent_id ? 1 : 0]?.changes ?? 0;
  if (updated === 0) {
    // The tree changed between the read and the write. Look again: the read then says why, or
    // the move goes through. A second refusal means another move keeps winning; report a cycle.
    if (attempt > 0) throw new AppError("HIERARCHY_CYCLE");
    return reparentTask(d1, scope, ref, parentNumber, via, attempt + 1);
  }
  return readTask(db, ctx.id);
}

async function readTask(db: Db, id: string): Promise<Task> {
  const [row, ancestors] = await db.batch([
    raw(
      db,
      sql`select ${TASK_SELECT} from task t join project p on p.id = t.project_id where t.id = ${id}`,
    ),
    raw(
      db,
      sql`select a.id, a.number, a.title, a.depth, p.key from task a join project p on p.id = a.project_id
        where a.id in (${chainIds(sql`(select parent_id from task where id = ${id})`)})
        order by a.depth`,
    ),
  ]);
  const task = row?.rows[0] as TaskRow | undefined;
  if (!task) throw new AppError("NOT_FOUND");
  return toTask(
    task,
    (ancestors?.rows ?? []).map((a) => ({
      id: a.id as string,
      number: a.number as number,
      title: a.title as string,
      ref: formatTaskRef(a.key as string, a.number as number),
    })),
  );
}

// ---------------------------------------------------------------------------------------------
// Archive and restore (feature 003 User Story 5; FR-025–FR-027)

interface ArchiveContext {
  id: string;
  project_id: string;
  project_key: string;
  project_archived_at: number | null;
  parent_id: string | null;
  archived_at: number | null;
  archive_root_id: string | null;
  root_number: number | null;
  parent_number: number | null;
  parent_archived_at: number | null;
  status_category: StatusCategory;
  subtree_count: number;
}

async function archiveContext(
  db: Db,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
): Promise<ArchiveContext> {
  const ctx = (
    await db.k.executeQuery(
      sql<ArchiveContext>`select t.id, t.project_id, p.key as project_key,
          p.archived_at as project_archived_at, t.parent_id, t.archived_at, t.archive_root_id,
          r.number as root_number, pt.number as parent_number,
          pt.archived_at as parent_archived_at, t.status_category,
          (select count(*) from task d where d.id in (${subtreeIds(sql`t.id`)})
            and d.archived_at is null) as subtree_count
        from task t join project p on p.id = t.project_id
        left join task r on r.id = t.archive_root_id
        left join task pt on pt.id = t.parent_id
        where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
          and t.number = ${ref.number}`.compile(db.k),
    )
  ).rows[0];
  if (!ctx) throw new AppError("NOT_FOUND");
  if (ctx.project_archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  return ctx;
}

/**
 * Archives a task with its live descendants (FR-025), all sharing its `archive_root_id`, and
 * takes them out of the ancestors' progress. Nothing is deleted (FR-027).
 */
export async function archiveTask(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  via: ChangeVia,
  attempt = 0,
): Promise<{ count: number; projectId: string }> {
  const db = getDb(d1);
  const ctx = await archiveContext(db, scope, ref);
  if (ctx.archived_at !== null) return { count: 0, projectId: ctx.project_id };
  const now = Date.now();
  // Pinned to the parent and status the progress change was worked out from.
  const live = sql`exists (select 1 from task t join project p on p.id = t.project_id
    where t.id = ${ctx.id} and t.archived_at is null and p.archived_at is null
      and t.parent_id is ${ctx.parent_id} and t.status_category = ${ctx.status_category})`;
  const archived = sql`exists (select 1 from task where id = ${ctx.id} and archived_at = ${now})`;
  const ownDone = isDoneCategory(ctx.status_category) ? 1 : 0;
  const results = await db.batch(
    [
      chainCounters(
        db,
        ctx.parent_id,
        sql`-(select descendant_count + 1 from task where id = ${ctx.id})`,
        sql`-(select descendant_done_count + ${ownDone} from task where id = ${ctx.id})`,
        live,
      ),
      raw(
        db,
        sql`update task set archived_at = ${now}, archived_by = ${scope.actor.userId},
            archive_root_id = ${ctx.id}
          where (id = ${ctx.id} or id in (${subtreeIds(ctx.id)})) and archived_at is null
            and (${live})`,
      ),
      guardedChange(db, archived, {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.id },
        action: "task.archived",
        actorId: scope.actor.userId,
        via,
        changes: { subtreeCount: ctx.subtree_count },
        at: now,
      }),
      // Each descendant archived with it records that in its own history (feature 004 R3).
      changeEventsForTasks(
        db,
        {
          workspaceId: scope.workspaceId,
          action: "task.archived",
          actorId: scope.actor.userId,
          via,
          changes: { archiveRootId: ctx.id },
          at: now,
        },
        sql`from task d where d.archive_root_id = ${ctx.id} and d.id != ${ctx.id}
          and d.archived_at = ${now}`,
      ),
    ].filter((q): q is Compilable => q !== null),
  );
  const count = results[ctx.parent_id ? 1 : 0]?.changes ?? 0;
  if (count === 0) {
    // Lost a race: read again, which reports an archive, or archive from where the task is now.
    if (attempt > 0) throw new AppError("INTERNAL_ERROR");
    return archiveTask(d1, scope, ref, via, attempt + 1);
  }
  return { count, projectId: ctx.project_id };
}

/** Where the restore's update sits in its batch, after the descendants' change records. */
const RESTORE_UPDATE_INDEX = 1;

/**
 * Restores a task and exactly the subtree archived with it (FR-026). A task archived with its
 * parent, or below an archived parent, can't come back on its own.
 */
export async function restoreTask(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  via: ChangeVia,
): Promise<{ count: number; projectId: string }> {
  const db = getDb(d1);
  const ctx = await archiveContext(db, scope, ref);
  if (ctx.archived_at === null) return { count: 0, projectId: ctx.project_id };
  if (ctx.archive_root_id !== ctx.id) {
    const parentRef = formatTaskRef(ctx.project_key, ctx.root_number as number);
    throw new AppError("PARENT_ARCHIVED", { parentRef }, { parent: parentRef });
  }
  if (ctx.parent_archived_at !== null) {
    const parentRef = formatTaskRef(ctx.project_key, ctx.parent_number as number);
    throw new AppError("PARENT_ARCHIVED", { parentRef }, { parent: parentRef });
  }
  const now = Date.now();
  const allowed = sql`exists (select 1 from task t join project p on p.id = t.project_id
    where t.id = ${ctx.id} and t.archive_root_id = ${ctx.id} and p.archived_at is null
      and (t.parent_id is null or exists (select 1 from task pt where pt.id = t.parent_id
        and pt.archived_at is null)))`;
  const restored = sql`exists (select 1 from task where id = ${ctx.id} and archived_at is null
    and updated_at = ${now})`;
  const ownDone = isDoneCategory(ctx.status_category) ? 1 : 0;
  const results = await db.batch(
    [
      // Before the update, which clears what identifies the subtree (feature 004 R3). Same guard,
      // so the events are written exactly when the restore happens.
      changeEventsForTasks(
        db,
        {
          workspaceId: scope.workspaceId,
          action: "task.restored",
          actorId: scope.actor.userId,
          via,
          changes: { archiveRootId: ctx.id },
          at: now,
        },
        sql`from task d where d.archive_root_id = ${ctx.id} and d.id != ${ctx.id} and (${allowed})`,
      ),
      raw(
        db,
        sql`update task set archived_at = null, archived_by = null, archive_root_id = null,
            updated_at = case when id = ${ctx.id} then ${now} else updated_at end,
            updated_by = case when id = ${ctx.id} then ${scope.actor.userId} else updated_by end
          where archive_root_id = ${ctx.id} and (${allowed})`,
      ),
      chainCounters(
        db,
        ctx.parent_id,
        sql`(select descendant_count + 1 from task where id = ${ctx.id})`,
        sql`(select descendant_done_count + ${ownDone} from task where id = ${ctx.id})`,
        restored,
      ),
      guardedChange(db, restored, {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.id },
        action: "task.restored",
        actorId: scope.actor.userId,
        via,
        changes: {},
        at: now,
      }),
    ].filter((q): q is Compilable => q !== null),
  );
  const count = results[RESTORE_UPDATE_INDEX]?.changes ?? 0;
  if (count === 0) {
    const now = await archiveContext(db, scope, ref);
    if (now.archived_at === null) return { count: 0, projectId: ctx.project_id };
    const parentRef =
      ctx.parent_number === null ? ref.key : formatTaskRef(ctx.project_key, ctx.parent_number);
    throw new AppError("PARENT_ARCHIVED", { parentRef }, { parent: parentRef });
  }
  return { count, projectId: ctx.project_id };
}
