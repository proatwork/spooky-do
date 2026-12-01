/**
 * Event details (feature 012 research R8): the rows behind one event a plugin installation was
 * sent, read in one batch. Only events the installation has a delivery for, in its workspace
 * (constitution VI).
 */
import type { StatusCategory } from "@ppm/shared";
import { sql } from "kysely";
import { raw } from "./change-events";
import { getDb } from "./db";

export interface EventRows {
  change: {
    id: string;
    action: string;
    changes: Record<string, unknown>;
    projectId: string | null;
    subjectType: "project" | "task";
    subjectId: string;
    actorId: string;
    actorName: string;
    via: "app" | "api" | "mcp" | "plugin";
    sequence: number;
    createdAt: number;
    workspaceId: string;
  };
  project: { id: string; key: string; name: string } | null;
  task: {
    id: string;
    ref: string;
    title: string;
    columnId: string;
    status: string;
    statusCategory: StatusCategory;
    priority: string;
    parentId: string | null;
    depth: number;
    archived: boolean;
  } | null;
  comment: { id: string; body: string | null } | null;
  /** The file an `attachment.*` change names; null once it has been purged. */
  attachment: {
    id: string;
    kind: "file" | "dropbox";
    name: string;
    size: number | null;
    type: string | null;
  } | null;
  fromColumn: { name: string; category: StatusCategory } | null;
  /** The column the change moved the task to (not necessarily where it is now). */
  toColumn: { name: string; category: StatusCategory } | null;
}

/** The rows for `eventId` (`{changeId}:{name}…`), or null when it isn't this installation's. */
export async function eventRows(
  d1: D1Database,
  input: { workspaceId: string; installationId: string; eventId: string },
): Promise<EventRows | null> {
  const changeId = input.eventId.split(":")[0] ?? "";
  const db = getDb(d1);
  const change = sql`(select * from change_event where id = ${changeId}
    and workspace_id = ${input.workspaceId})`;
  const [changeRes, projectRes, taskRes, commentRes, fromRes, toRes, fileRes] = await db.batch([
    raw(
      db,
      sql`select ce.id, ce.action, ce.changes, ce.project_id, ce.subject_type, ce.subject_id,
          ce.actor_id, u.name as actor_name, ce.via, ce.sequence, ce.created_at, ce.workspace_id
        from ${change} ce join "user" u on u.id = ce.actor_id
        where exists (select 1 from plugin_delivery d where d.installation_id = ${input.installationId}
          and d.idempotency_key = ${input.eventId})`,
    ),
    raw(
      db,
      sql`select p.id, p.key, p.name from project p
        where p.id = (select project_id from ${change}) and p.workspace_id = ${input.workspaceId}`,
    ),
    raw(
      db,
      sql`select t.id, p.key || '-' || t.number as ref, t.title, t.column_id, c.name as status,
          t.status_category, t.priority, t.parent_id, t.depth, t.archived_at
        from task t join project p on p.id = t.project_id
        left join workflow_column c on c.id = t.column_id
        where t.id = (select subject_id from ${change} where subject_type = 'task')
          and p.workspace_id = ${input.workspaceId}`,
    ),
    raw(
      db,
      sql`select id, body from comment
        where id = (select json_extract(changes, '$.commentId') from ${change})
          and workspace_id = ${input.workspaceId}`,
    ),
    raw(
      db,
      sql`select name, category from workflow_column
        where id = (select json_extract(changes, '$.fromColumnId') from ${change})`,
    ),
    raw(
      db,
      sql`select name, category from workflow_column
        where id = (select json_extract(changes, '$.columnId') from ${change})`,
    ),
    // Never the Dropbox address (FR-030).
    raw(
      db,
      sql`select id, kind, name, size, type from attachment
        where id = (select json_extract(changes, '$.attachmentId') from ${change})
          and workspace_id = ${input.workspaceId}`,
    ),
  ]);
  const c = changeRes?.rows[0];
  if (!c) return null;
  const p = projectRes?.rows[0];
  const t = taskRes?.rows[0];
  const m = commentRes?.rows[0];
  const f = fromRes?.rows[0];
  const to = toRes?.rows[0];
  const file = fileRes?.rows[0];
  return {
    change: {
      id: c.id as string,
      action: c.action as string,
      changes: JSON.parse(c.changes as string) as Record<string, unknown>,
      projectId: (c.project_id as string | null) ?? null,
      subjectType: c.subject_type as "project" | "task",
      subjectId: c.subject_id as string,
      actorId: c.actor_id as string,
      actorName: c.actor_name as string,
      via: c.via as EventRows["change"]["via"],
      sequence: c.sequence as number,
      createdAt: c.created_at as number,
      workspaceId: c.workspace_id as string,
    },
    project: p ? { id: p.id as string, key: p.key as string, name: p.name as string } : null,
    task: t
      ? {
          id: t.id as string,
          ref: t.ref as string,
          title: t.title as string,
          columnId: t.column_id as string,
          status: (t.status as string | null) ?? "",
          statusCategory: t.status_category as StatusCategory,
          priority: t.priority as string,
          parentId: (t.parent_id as string | null) ?? null,
          depth: t.depth as number,
          archived: t.archived_at !== null,
        }
      : null,
    comment: m ? { id: m.id as string, body: (m.body as string | null) ?? null } : null,
    attachment: file
      ? {
          id: file.id as string,
          kind: file.kind as "file" | "dropbox",
          name: file.name as string,
          size: (file.size as number | null) ?? null,
          type: (file.type as string | null) ?? null,
        }
      : null,
    fromColumn: f ? { name: f.name as string, category: f.category as StatusCategory } : null,
    toColumn: to ? { name: to.name as string, category: to.category as StatusCategory } : null,
  };
}
