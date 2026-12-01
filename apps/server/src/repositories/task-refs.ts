/**
 * Task references (feature 008 research R8): what `ONB-7` in a text points to, for its chip. One
 * read for every reference of a text, filtered by the scope's workspace (constitution VI).
 */
import { formatTaskRef, type StatusCategory } from "@ppm/shared";
import { sql } from "kysely";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

export interface TaskRef {
  ref: string;
  title: string;
  status: { name: string; category: StatusCategory };
}

/**
 * The live tasks among `refs` (`[key, number]` pairs) that the scope's workspace holds. A
 * reference to an archived task, a task of an archived project, another workspace's task or no
 * task at all is left out, so it stays plain text (FR-017).
 */
export async function lookupTaskRefs(
  d1: D1Database,
  scope: WorkspaceScope,
  refs: readonly (readonly [string, number])[],
): Promise<TaskRef[]> {
  if (refs.length === 0) return [];
  const db = getDb(d1);
  const rows = (
    await db.k.executeQuery(
      sql<{
        key: string;
        number: number;
        title: string;
        category: StatusCategory;
        name: string;
      }>`select p.key, t.number, t.title, t.status_category as category, c.name
        from json_each(${JSON.stringify(refs)}) r
          join project p on p.workspace_id = ${scope.workspaceId}
            and p.key = json_extract(r.value, '$[0]')
          join task t on t.project_id = p.id and t.workspace_id = ${scope.workspaceId}
            and t.number = json_extract(r.value, '$[1]')
          join workflow_column c on c.id = t.column_id
        where t.archived_at is null and p.archived_at is null
        order by r.key`.compile(db.k),
    )
  ).rows;
  return rows.map((r) => ({
    ref: formatTaskRef(r.key, r.number),
    title: r.title,
    status: { name: r.name, category: r.category },
  }));
}
