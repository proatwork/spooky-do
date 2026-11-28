/**
 * My tasks (feature 006 research R13, spec FR-024–FR-027): the open tasks and subtasks assigned to
 * the caller in one workspace. "Open" uses status categories, never column names (constitution
 * XVI). One batch: the rows and their ancestor chains.
 */
import { formatTaskRef, MY_TASKS_LIMIT, type Priority, type StatusCategory } from "@ppm/shared";
import { sql } from "kysely";
import { raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import { ancestorsQuery, groupAncestors, type TaskAncestor } from "./tasks";

export interface MyTask {
  id: string;
  ref: string;
  number: number;
  title: string;
  columnId: string;
  priority: Priority;
  dueDate: string | null;
  ancestors: TaskAncestor[];
  project: { key: string; name: string };
  column: { name: string; category: StatusCategory };
}

interface Row {
  id: string;
  project_key: string;
  project_name: string;
  number: number;
  title: string;
  column_id: string;
  column_name: string;
  status_category: StatusCategory;
  priority: Priority;
  due_date: string | null;
}

export async function myTasks(d1: D1Database, scope: WorkspaceScope): Promise<MyTask[]> {
  const db = getDb(d1);
  const open = sql`from task_assignee a
      join task t on t.id = a.task_id
      join project p on p.id = t.project_id
      join workflow_column wc on wc.id = t.column_id
    where a.user_id = ${scope.actor.userId} and t.workspace_id = ${scope.workspaceId}
      and t.archived_at is null and p.archived_at is null
      and t.status_category not in ('done', 'cancelled')`;
  const [rows, ancestors] = await db.batch([
    raw(
      db,
      // FR-026: soonest due first (overdue dates sort first), no date last, then Urgent → None.
      sql`select t.id, p.key as project_key, p.name as project_name, t.number, t.title,
          t.column_id, wc.name as column_name, t.status_category, t.priority, t.due_date
        ${open}
        order by t.due_date is null, t.due_date,
          case t.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2
            when 'low' then 3 else 4 end,
          p.key, t.number
        limit ${MY_TASKS_LIMIT}`,
    ),
    ancestorsQuery(db, sql`select t.id ${open}`),
  ]);
  const chains = groupAncestors(ancestors?.rows ?? []);
  return ((rows?.rows ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    ref: formatTaskRef(r.project_key, r.number),
    number: r.number,
    title: r.title,
    columnId: r.column_id,
    priority: r.priority,
    dueDate: r.due_date,
    ancestors: chains.get(r.id) ?? [],
    project: { key: r.project_key, name: r.project_name },
    column: { name: r.column_name, category: r.status_category },
  }));
}
