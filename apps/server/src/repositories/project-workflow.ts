/**
 * A project's workflow (feature 009 User Story 7; FR-020–FR-022; research R3, R5): switching to
 * another template or linking a detached project back, both with a column-by-column mapping, and
 * detaching to the project's own copy of its columns. Tasks move to the new columns in the
 * background (`column_move`), while the board shows the old ones as moving.
 */
import { type ChangeVia, defaultMapping, freshRanks } from "@ppm/shared";
import { sql } from "kysely";
import { AppError } from "../http/errors";
import { newId } from "../lib/ids";
import { changeEventInsert, raw } from "./change-events";
import { getDb } from "./db";
import type { Column } from "./projects";
import type { WorkspaceScope } from "./scope";
import { getTemplate, type Template } from "./templates";
import { startProjectMoves } from "./workflow-moves";

interface WorkflowContext {
  project_id: string;
  project_key: string;
  project_archived_at: number | null;
  template_id: string;
  template_name: string;
  template_project_id: string | null;
  template_version: number;
  allow_detach: 0 | 1;
}

interface ColumnWithTasks extends Column {
  tasks: number;
}

/** The project, its template, the detach lock, its columns with task counts, and any running change. */
async function workflowContext(d1: D1Database, scope: WorkspaceScope, key: string) {
  const db = getDb(d1);
  const upper = key.toUpperCase();
  const project = sql`(select id from project where workspace_id = ${scope.workspaceId} and key = ${upper})`;
  const [ctxRows, columnRows, runningRows] = await db.batch([
    raw(
      db,
      sql`select p.id as project_id, p.key as project_key, p.archived_at as project_archived_at,
          wt.id as template_id, wt.name as template_name, wt.project_id as template_project_id,
          wt.version as template_version,
          coalesce((select allow_detach from workspace_workflow where workspace_id = p.workspace_id), 1)
            as allow_detach
        from project p join workflow_template wt on wt.id = p.template_id
        where p.workspace_id = ${scope.workspaceId} and p.key = ${upper}`,
    ),
    raw(
      db,
      sql`select c.id, c.name, c.category, c.color, c.icon,
          (select count(*) from task t where t.project_id = ${project} and t.column_id = c.id)
            as tasks
        from workflow_column c
        where c.template_id = (select template_id from project where id = ${project})
          and c.removed_at is null
        order by c.rank, c.id`,
    ),
    // A change still emptying columns of this project, or of the template it shares.
    raw(
      db,
      sql`select exists (select 1 from column_move m where m.project_id = ${project}
          or m.from_column_id in (select id from workflow_column
            where template_id = (select template_id from project where id = ${project})))
        as running`,
    ),
  ]);
  const ctx = ctxRows?.rows[0] as unknown as WorkflowContext | undefined;
  if (!ctx) throw new AppError("NOT_FOUND");
  return {
    ctx,
    columns: ((columnRows?.rows ?? []) as unknown as ColumnWithTasks[]).map((c) => ({
      ...c,
      tasks: Number(c.tasks),
    })),
    running: Number(runningRows?.rows[0]?.running ?? 0) === 1,
  };
}

export interface WorkflowPreview {
  columns: (Column & { tasks: number })[];
  target: Template;
  mapping: Record<string, string>;
}

/** What a switch or link would do, with the default mapping (FR-021). Detach maps each column to its own copy. */
export async function previewWorkflow(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  templateId: string | undefined,
): Promise<WorkflowPreview> {
  const { ctx, columns } = await workflowContext(d1, scope, key);
  const target = await getTemplate(
    d1,
    { kind: "workspace", workspaceId: scope.workspaceId },
    templateId ?? ctx.template_id,
  );
  if (templateId && target.scope === "project") throw new AppError("NOT_FOUND");
  const mapping =
    templateId === undefined
      ? Object.fromEntries(columns.map((c) => [c.id, c.id]))
      : defaultMapping(columns, target.columns);
  return { columns, target, mapping };
}

export type WorkflowChange =
  | { action: "detach" }
  | { action: "link"; templateId: string; mapping: Record<string, string> };

/**
 * Detaches, switches or links (FR-020–FR-022). The project points at its new template at once;
 * its tasks follow in the background, attributed to the admin, with `project.workflow_changed`.
 */
export async function changeWorkflow(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  change: WorkflowChange,
  via: ChangeVia,
): Promise<{ projectId: string; projectKey: string }> {
  const db = getDb(d1);
  const { ctx, columns, running } = await workflowContext(d1, scope, key);
  if (ctx.project_archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  if (running) throw new AppError("WORKFLOW_CHANGE_RUNNING");
  const detached = ctx.template_project_id !== null;
  const now = Date.now();
  // Pinned to the project's template, and to the version its columns were read at: an edit to
  // that template in between (a column removed or added) would make the mapping stale.
  const source = sql<boolean>`exists (select 1 from project where id = ${ctx.project_id}
    and template_id = ${ctx.template_id} and archived_at is null)
    and exists (select 1 from workflow_template where id = ${ctx.template_id}
      and version = ${ctx.template_version})`;
  let unchanged = source;

  let toTemplateId: string;
  let toTemplateName: string;
  let mapping: Record<string, string>;
  const writes = [];
  if (change.action === "detach") {
    if (detached) throw new AppError("VALIDATION_FAILED", { action: "detach" });
    if (ctx.allow_detach !== 1) throw new AppError("DETACH_LOCKED");
    toTemplateId = newId();
    toTemplateName = ctx.template_name;
    const ranks = freshRanks(columns.length);
    const copies = columns.map((c) => ({ ...c, copy: newId() }));
    mapping = Object.fromEntries(copies.map((c) => [c.id, c.copy]));
    writes.push(
      raw(
        db,
        sql`insert into workflow_template (id, workspace_id, project_id, name, name_key,
            created_at, created_by, updated_at, updated_by)
          select ${toTemplateId}, ${scope.workspaceId}, ${ctx.project_id}, ${ctx.template_name},
            '', ${now}, ${scope.actor.userId}, ${now}, ${scope.actor.userId} where ${unchanged}`,
      ),
      ...copies.map((c, i) =>
        raw(
          db,
          sql`insert into workflow_column (id, template_id, name, category, position, color, icon, rank)
            select ${c.copy}, ${toTemplateId}, ${c.name}, ${c.category}, ${i + 1}, ${c.color},
              ${c.icon}, ${ranks[i]} where ${unchanged}`,
        ),
      ),
    );
  } else {
    const target = await getTemplate(
      d1,
      { kind: "workspace", workspaceId: scope.workspaceId },
      change.templateId,
    ).catch(() => null);
    if (!target || target.scope === "project" || target.id === ctx.template_id) {
      throw new AppError("VALIDATION_FAILED", { templateId: change.templateId });
    }
    const targets = new Set(target.columns.map((c) => c.id));
    const complete =
      columns.every((c) => targets.has(change.mapping[c.id] ?? "")) &&
      Object.keys(change.mapping).every((id) => columns.some((c) => c.id === id));
    if (!complete) throw new AppError("VALIDATION_FAILED", { mapping: "incomplete" });
    toTemplateId = target.id;
    toTemplateName = target.name;
    mapping = change.mapping;
    // And to the target as it was read: its columns are the mapping's targets.
    unchanged = sql<boolean>`${source} and exists (select 1 from workflow_template
      where id = ${target.id} and version = ${target.version} and deleted_at is null)`;
  }
  const kind = change.action === "detach" ? "detached" : "linked";
  writes.push(
    // The moves are written before the project flips, while the guard still holds.
    startProjectMoves(db, ctx.project_id, mapping, kind, scope.actor.userId, via, now, unchanged),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "project", id: ctx.project_id },
        action: "project.workflow_changed",
        actorId: scope.actor.userId,
        via,
        changes: {
          kind,
          fromTemplateId: ctx.template_id,
          toTemplateId,
          toTemplateName,
          mapping,
        },
        at: now,
      },
      unchanged,
    ),
    ...(detached && change.action === "link"
      ? // The project's own columns go with it; history keeps their names (FR-023).
        [
          raw(
            db,
            sql`update workflow_template set deleted_at = ${now} where id = ${ctx.template_id}
              and project_id = ${ctx.project_id} and ${unchanged}`,
          ),
        ]
      : []),
    raw(
      db,
      sql`update project set template_id = ${toTemplateId}, updated_at = ${now}
        where id = ${ctx.project_id} and ${unchanged}`,
    ),
  );
  const results = await db.batch(writes);
  // Nothing was written: the project or a template changed since the read. Read again.
  if ((results.at(-1)?.changes ?? 0) === 0) throw new AppError("TEMPLATE_CHANGED");
  return { projectId: ctx.project_id, projectKey: ctx.project_key };
}
