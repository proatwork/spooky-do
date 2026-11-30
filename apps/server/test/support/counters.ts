/**
 * Feature 009 research R8 and SC-003: every task's progress counters, recomputed from scratch and
 * compared with the stored ones. A descendant counts towards a task when it shares the task's
 * archive root: live tasks count live descendants, and an archived subtree keeps its own counts
 * for a restore, leaving out parts archived on their own earlier.
 */
import { env } from "cloudflare:workers";

export interface CounterMismatch {
  id: string;
  stored: [number, number];
  expected: [number, number];
}

export async function counterMismatches(projectId: string): Promise<CounterMismatch[]> {
  const { results } = await env.DB.prepare(
    `with recursive anc(d, a) as (
        select id, parent_id from task where project_id = ?1 and parent_id is not null
        union all
        select anc.d, t.parent_id from anc join task t on t.id = anc.a where t.parent_id is not null)
      select x.id, x.descendant_count as count, x.descendant_done_count as done,
        (select count(*) from anc join task d on d.id = anc.d
          where anc.a = x.id and d.archive_root_id is x.archive_root_id) as want_count,
        (select count(*) from anc join task d on d.id = anc.d
          where anc.a = x.id and d.archive_root_id is x.archive_root_id
            and d.status_category in ('done', 'cancelled')) as want_done
      from task x where x.project_id = ?1`,
  )
    .bind(projectId)
    .all<{ id: string; count: number; done: number; want_count: number; want_done: number }>();
  return results
    .filter((r) => r.count !== r.want_count || r.done !== r.want_done)
    .map((r) => ({ id: r.id, stored: [r.count, r.done], expected: [r.want_count, r.want_done] }));
}

/** Every task's category equals its column's, and no task sits in a removed column. */
export async function strandedTasks(projectId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `select t.id from task t join workflow_column c on c.id = t.column_id
      join project p on p.id = t.project_id
      where t.project_id = ? and (t.status_category != c.category or c.removed_at is not null
        or c.template_id != p.template_id)`,
  )
    .bind(projectId)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}
