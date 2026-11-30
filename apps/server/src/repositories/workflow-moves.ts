/**
 * The re-mapping work list (feature 009 data-model.md `column_move`; research R5, R8). Removing
 * a column, changing a category, detaching and linking each insert one row per project and
 * column to empty; the worker moves those tasks in bounded chunks, keeping every ancestor's
 * progress counters right, and records one `task.moved` per task with the reason.
 */
import {
  type ChangeVia,
  type ColumnMoveKind,
  isDoneCategory,
  ranksAfter,
  type StatusCategory,
  WORKFLOW_MOVE_CHUNK,
} from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { raw } from "./change-events";
import { type Db, getDb } from "./db";

export interface MoveSpec {
  fromColumnId: string;
  toColumnId: string;
  kind: ColumnMoveKind;
  actorId: string;
  via: ChangeVia;
}

/**
 * One `column_move` row for every project on `templateId` that has tasks in the column (archived
 * ones too: template edits apply to archived projects). One statement whatever the number of
 * projects. For a category change (`from = to`), only tasks whose category differs count.
 */
export function startTemplateMoves(
  db: Db,
  templateId: string,
  move: MoveSpec,
  at: number,
  newCategory?: StatusCategory,
  guard: RawBuilder<unknown> = sql`1`,
): Compilable {
  const pending =
    move.fromColumnId === move.toColumnId ? sql`t.status_category != ${newCategory ?? ""}` : sql`1`;
  return raw(
    db,
    sql`insert or ignore into column_move
        (id, project_id, from_column_id, to_column_id, kind, actor_id, via, created_at)
      select lower(hex(randomblob(16))), p.id, ${move.fromColumnId}, ${move.toColumnId},
        ${move.kind}, ${move.actorId}, ${move.via}, ${at}
      from project p where p.template_id = ${templateId}
        and exists (select 1 from task t where t.project_id = p.id
          and t.column_id = ${move.fromColumnId} and ${pending})
        and (${guard})`,
  );
}

/** One `column_move` row per column of one project (detach, link, switch). */
export function startProjectMoves(
  db: Db,
  projectId: string,
  mapping: Record<string, string>,
  kind: ColumnMoveKind,
  actorId: string,
  via: ChangeVia,
  at: number,
  guard: RawBuilder<unknown> = sql`1`,
): Compilable {
  const pairs = Object.entries(mapping).map(([from, to]) => ({ from, to }));
  return raw(
    db,
    sql`insert or ignore into column_move
        (id, project_id, from_column_id, to_column_id, kind, actor_id, via, created_at)
      select lower(hex(randomblob(16))), ${projectId}, json_extract(j.value, '$.from'),
        json_extract(j.value, '$.to'), ${kind}, ${actorId}, ${via}, ${at}
      from json_each(${JSON.stringify(pairs)}) j
      where exists (select 1 from task t where t.project_id = ${projectId}
        and t.column_id = json_extract(j.value, '$.from'))
        and (${guard})`,
  );
}

/**
 * Whether a change is still running on any of these columns or projects, which blocks starting
 * another one (research R5 "One change at a time").
 */
export function runningMovesQuery(
  db: Db,
  where: { templateId?: string; projectId?: string },
): Compilable {
  return raw(
    db,
    sql`select exists (select 1 from column_move m
        where ${where.templateId ?? null} is not null and (
          m.from_column_id in (select id from workflow_column where template_id = ${where.templateId ?? null})
          or m.project_id in (select id from project where template_id = ${where.templateId ?? null}))
        or m.project_id = ${where.projectId ?? null}) as running`,
  );
}

interface MoveRow {
  id: string;
  project_id: string;
  workspace_id: string;
  from_column_id: string;
  to_column_id: string;
  to_category: StatusCategory;
  kind: ColumnMoveKind;
  actor_id: string;
  via: ChangeVia;
}

interface ChunkTask {
  id: string;
  status_category: StatusCategory;
  rank: string;
}

export type ChunkResult =
  | { kind: "idle" }
  | { kind: "moved"; projectId: string; count: number }
  | { kind: "finished"; projectId: string };

/**
 * Moves one chunk of the oldest pending move (research R5). The batch's statements all apply only
 * to tasks still in the state they were read in (`column_id = from` and the read category), so a
 * person dragging a task meanwhile is skipped rather than counted twice (R8).
 */
export async function processChunk(d1: D1Database, now: number): Promise<ChunkResult> {
  const db = getDb(d1);
  const { rows: moves } = await db.k.executeQuery(
    sql<MoveRow>`select m.id, m.project_id, p.workspace_id, m.from_column_id, m.to_column_id,
        c.category as to_category, m.kind, m.actor_id, m.via
      from column_move m join project p on p.id = m.project_id
      join workflow_column c on c.id = m.to_column_id
      order by m.created_at, m.id limit 1`.compile(db.k),
  );
  const move = moves[0];
  if (!move) return { kind: "idle" };
  const same = move.from_column_id === move.to_column_id;
  const [taskRows, lastRows] = await db.batch([
    raw(
      db,
      sql`select id, status_category, rank from task
        where project_id = ${move.project_id} and column_id = ${move.from_column_id}
          and (${same ? 0 : 1} or status_category != ${move.to_category})
        order by rank, id limit ${WORKFLOW_MOVE_CHUNK}`,
    ),
    raw(
      db,
      sql`select rank from task where project_id = ${move.project_id}
        and column_id = ${move.to_column_id} order by rank desc, id desc limit 1`,
    ),
  ]);
  const tasks = (taskRows?.rows ?? []) as unknown as ChunkTask[];
  if (tasks.length === 0) {
    await db.k.deleteFrom("column_move").where("id", "=", move.id).execute();
    return { kind: "finished", projectId: move.project_id };
  }
  const last = (lastRows?.rows[0]?.rank as string | undefined) ?? null;
  // Appended after the target's last task, in their previous order (FR-015).
  const ranks = same ? tasks.map((t) => t.rank) : ranksAfter(last, tasks.length);
  const items = tasks.map((t, i) => {
    const delta =
      (isDoneCategory(move.to_category) ? 1 : 0) - (isDoneCategory(t.status_category) ? 1 : 0);
    return { id: t.id, old: t.status_category, rank: ranks[i] as string, delta };
  });
  const json = JSON.stringify(items);
  const crossing = JSON.stringify(items.filter((i) => i.delta !== 0));
  // Tasks of this chunk still as they were read.
  const unchanged = sql`select j.value as v from json_each(${json}) j join task t
    on t.id = json_extract(j.value, '$.id') and t.column_id = ${move.from_column_id}
      and t.status_category = json_extract(j.value, '$.old')`;
  await db.batch([
    // 1. Ancestors' done counts, summed per ancestor. Only ancestors with the task's archive
    //    root: counts above an archived subtree already left out the whole subtree (R8).
    raw(
      db,
      sql`with recursive moving(id, delta) as (
          select json_extract(j.value, '$.id'), json_extract(j.value, '$.delta')
          from json_each(${crossing}) j join task t
            on t.id = json_extract(j.value, '$.id') and t.column_id = ${move.from_column_id}
              and t.status_category = json_extract(j.value, '$.old')),
        chain(anc, delta, root) as (
          select t.parent_id, m.delta, t.archive_root_id from moving m join task t on t.id = m.id
            where t.parent_id is not null
          union all
          select t.parent_id, c.delta, c.root from chain c join task t on t.id = c.anc
            where t.parent_id is not null),
        totals(anc, delta) as (
          select c.anc, sum(c.delta) from chain c join task a on a.id = c.anc
            where a.archive_root_id is c.root group by c.anc)
        update task set descendant_done_count = descendant_done_count
            + (select delta from totals where totals.anc = task.id)
        where id in (select anc from totals)`,
    ),
    // 2. One `task.moved` per task this batch moves, with why (research R5). Written before the
    //    update, from the same pre-state, so a batch that lost a race to another worker writes
    //    none: tasks already moved no longer match `unchanged`.
    raw(
      db,
      sql`insert into change_event
          (id, workspace_id, project_id, subject_type, subject_id, sequence, action, actor_id,
           via, changes, created_at)
        select lower(hex(randomblob(16))), d.workspace_id, d.project_id, 'task', d.id,
          coalesce((select max(e.sequence) from change_event e
            where e.subject_type = 'task' and e.subject_id = d.id), 0) + 1,
          'task.moved', ${move.actor_id}, ${move.via},
          json_object('columnId', ${move.to_column_id}, 'rank', json_extract(u.v, '$.rank'),
            'fromColumnId', ${move.from_column_id}, 'reason', ${move.kind},
            'category', ${move.to_category}, 'fromCategory', json_extract(u.v, '$.old')),
          ${now}
        from (${unchanged}) u join task d on d.id = json_extract(u.v, '$.id')
        where d.workspace_id = ${move.workspace_id}`,
    ),
    // 3. The tasks themselves.
    raw(
      db,
      sql`update task set column_id = ${move.to_column_id}, status_category = ${move.to_category},
          rank = json_extract(u.v, '$.rank'), updated_by = ${move.actor_id}, updated_at = ${now}
        from (${unchanged}) u
        where task.id = json_extract(u.v, '$.id')`,
    ),
  ]);
  return { kind: "moved", projectId: move.project_id, count: tasks.length };
}

/** Whether any move has waited longer than `ageMs`, for the cron wake-up (research R5). */
export async function hasStaleMoves(d1: D1Database, before: number): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("column_move")
    .select("id")
    .where("created_at", "<", before)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

/** Linked projects after `after`, by id, for the announce job's pages (research R9). */
export async function linkedProjects(
  d1: D1Database,
  templateId: string,
  after: string | null,
  limit: number,
): Promise<{ id: string; key: string }[]> {
  return getDb(d1)
    .k.selectFrom("project")
    .select(["id", "key"])
    .where("template_id", "=", templateId)
    .$if(after !== null, (q) => q.where("id", ">", after as string))
    .orderBy("id")
    .limit(limit)
    .execute();
}
