/**
 * Workflow templates and their columns (feature 009 data-model.md `workflow_template`,
 * `workflow_column`, `workspace_workflow`; research R3, R4, R7, R10).
 *
 * Every template is read through a view: a workspace (its own templates, the company's, and its
 * detached projects' own) or the company (Admin). Writes check the view's rights, then run as one
 * batch guarded on the template's `version`, so an editor working from a stale copy changes
 * nothing and gets `TEMPLATE_CHANGED` with the current template.
 */
import {
  type ChangeVia,
  type ColorPreset,
  type ColumnIcon,
  DEFAULT_COLOR,
  DEFAULT_ICON,
  freshRanks,
  isDoneCategory,
  labelNameKey,
  MAX_COLUMNS_PER_TEMPLATE,
  MAX_TEMPLATES_PER_SCOPE,
  rankBetween,
  STARTER_TEMPLATE_ID,
  type StatusCategory,
} from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { newId } from "../lib/ids";
import { type AuditEntryInput, auditWhen } from "./audit";
import { raw } from "./change-events";
import { type Db, getDb } from "./db";
import type { Column } from "./projects";
import type { Actor } from "./scope";
import { runningMovesQuery, startTemplateMoves } from "./workflow-moves";

export type TemplateScope = "company" | "workspace" | "project";

/** Who's looking: a workspace's members and admins, or Admin's deployment admins. */
export type TemplateView = { kind: "workspace"; workspaceId: string } | { kind: "company" };

export interface Template {
  id: string;
  name: string;
  scope: TemplateScope;
  version: number;
  columns: Column[];
  /** Removed columns whose tasks are still moving, with where to (spec FR-014). */
  movingColumns: (Column & { movingTo: string })[];
  isCompanyDefault: boolean;
  isWorkspaceDefault?: boolean;
  usage: { projects: number; workspaces?: number };
}

export interface WorkflowSettings {
  defaultTemplateId: string;
  inheritsCompanyDefault: boolean;
  allowDetach: boolean;
}

interface TemplateRow {
  id: string;
  name: string;
  workspace_id: string | null;
  project_id: string | null;
  version: number;
}

interface ColumnRow extends Column {
  template_id: string;
  rank: string;
}

const scopeOf = (row: TemplateRow): TemplateScope =>
  row.project_id !== null ? "project" : row.workspace_id === null ? "company" : "workspace";

/** Which templates a view sees: in lists (`withProjects` false) or when opening one. */
function visible(view: TemplateView, withProjects: boolean): RawBuilder<unknown> {
  if (view.kind === "company") return sql`wt.workspace_id is null and wt.project_id is null`;
  const projects = withProjects ? sql`or wt.project_id is not null` : sql``;
  return sql`(wt.workspace_id is null and wt.project_id is null)
    or (wt.workspace_id = ${view.workspaceId} and (wt.project_id is null ${projects}))`;
}

/** The workspace's default: its own choice, else the company's, else the starter (FR-017). */
function defaultsQuery(db: Db, view: TemplateView): Compilable {
  const ws = view.kind === "workspace" ? view.workspaceId : null;
  return raw(
    db,
    sql`select coalesce(d.default_template_id, ${STARTER_TEMPLATE_ID}) as company_default,
        w.default_template_id as workspace_default, coalesce(w.allow_detach, 1) as allow_detach
      from deployment_settings d left join workspace_workflow w on w.workspace_id = ${ws}
      where d.id = 1`,
  );
}

/** The templates `ids` selects, their live and moving columns and usage: one batch of five reads. */
function templateReads(db: Db, view: TemplateView, ids: RawBuilder<unknown>): Compilable[] {
  return [
    raw(
      db,
      sql`select wt.id, wt.name, wt.workspace_id, wt.project_id, wt.version
        from workflow_template wt where wt.id in (${ids}) order by wt.name_key, wt.id`,
    ),
    raw(
      db,
      sql`select c.id, c.template_id, c.name, c.category, c.color, c.icon, c.rank
        from workflow_column c where c.template_id in (${ids}) and c.removed_at is null
        order by c.rank, c.id`,
    ),
    raw(
      db,
      sql`select c.id, c.template_id, c.name, c.category, c.color, c.icon,
          c.replaced_by as moving_to
        from workflow_column c where c.template_id in (${ids}) and c.removed_at is not null
          and c.replaced_by is not null
          and exists (select 1 from column_move m where m.from_column_id = c.id)
        order by c.rank, c.id`,
    ),
    raw(
      db,
      // A workspace sees only its own projects; deployment-wide counts are Admin's (FR-024).
      sql`select template_id, count(*) as projects, count(distinct workspace_id) as workspaces
        from project where template_id in (${ids}) and ${inView(view, sql`workspace_id`)}
        group by template_id`,
    ),
    defaultsQuery(db, view),
  ];
}

type Rows = { rows: Record<string, unknown>[] };

function toTemplates(view: TemplateView, results: Rows[]): Template[] {
  const [templates, columns, moving, usage, defaults] = results.slice(-5) as [
    Rows,
    Rows,
    Rows,
    Rows,
    Rows,
  ];
  const d = defaults.rows[0] ?? {};
  const companyDefault = (d.company_default as string | undefined) ?? STARTER_TEMPLATE_ID;
  const workspaceDefault = (d.workspace_default as string | null | undefined) ?? companyDefault;
  const byTemplate = new Map<string, Column[]>();
  for (const c of columns.rows as unknown as ColumnRow[]) {
    const list = byTemplate.get(c.template_id) ?? [];
    list.push({ id: c.id, name: c.name, category: c.category, color: c.color, icon: c.icon });
    byTemplate.set(c.template_id, list);
  }
  const movingByTemplate = new Map<string, (Column & { movingTo: string })[]>();
  for (const c of moving.rows as unknown as (ColumnRow & { moving_to: string })[]) {
    const list = movingByTemplate.get(c.template_id) ?? [];
    list.push({
      id: c.id,
      name: c.name,
      category: c.category,
      color: c.color,
      icon: c.icon,
      movingTo: c.moving_to,
    });
    movingByTemplate.set(c.template_id, list);
  }
  const uses = new Map(
    (usage.rows as { template_id: string; projects: number; workspaces: number }[]).map((u) => [
      u.template_id,
      u,
    ]),
  );
  return (templates.rows as unknown as TemplateRow[]).map((row) => {
    const scope = scopeOf(row);
    const use = uses.get(row.id);
    return {
      id: row.id,
      name: row.name,
      scope,
      version: Number(row.version),
      columns: byTemplate.get(row.id) ?? [],
      movingColumns: movingByTemplate.get(row.id) ?? [],
      isCompanyDefault: row.id === companyDefault,
      ...(view.kind === "workspace" ? { isWorkspaceDefault: row.id === workspaceDefault } : {}),
      usage: {
        projects: Number(use?.projects ?? 0),
        ...(scope === "company" && view.kind === "company"
          ? { workspaces: Number(use?.workspaces ?? 0) }
          : {}),
      },
    };
  });
}

function settingsFrom(results: Rows[]): WorkflowSettings {
  const d = (results.at(-1)?.rows[0] ?? {}) as Record<string, unknown>;
  const company = (d.company_default as string | undefined) ?? STARTER_TEMPLATE_ID;
  const own = (d.workspace_default as string | null | undefined) ?? null;
  return {
    defaultTemplateId: own ?? company,
    inheritsCompanyDefault: own === null,
    allowDetach: Number(d.allow_detach ?? 1) === 1,
  };
}

/** The templates a view lists: a workspace's own first, then the company's (contracts). */
export async function listTemplates(
  d1: D1Database,
  view: TemplateView,
): Promise<{ templates: Template[]; settings: WorkflowSettings }> {
  const db = getDb(d1);
  const ids = sql`select wt.id from workflow_template wt
    where wt.deleted_at is null and (${visible(view, false)})`;
  const results = await db.batch(templateReads(db, view, ids));
  const templates = toTemplates(view, results);
  const own = templates.filter((t) => t.scope !== "company");
  const company = templates.filter((t) => t.scope === "company");
  return { templates: [...own, ...company], settings: settingsFrom(results) };
}

/** One template the view can see, or NOT_FOUND. */
export async function getTemplate(
  d1: D1Database,
  view: TemplateView,
  templateId: string,
): Promise<Template> {
  const db = getDb(d1);
  const results = await db.batch(templateReads(db, view, oneVisible(view, templateId)));
  const template = toTemplates(view, results)[0];
  if (!template) throw new AppError("NOT_FOUND");
  return template;
}

/** Rows of the view's workspace only; everything for Admin. */
function inView(view: TemplateView, column: RawBuilder<unknown>): RawBuilder<unknown> {
  return view.kind === "company" ? sql`1` : sql`${column} = ${view.workspaceId}`;
}

function oneVisible(view: TemplateView, templateId: string): RawBuilder<unknown> {
  return sql`select wt.id from workflow_template wt where wt.id = ${templateId}
    and wt.deleted_at is null and (${visible(view, true)})`;
}

// ---------------------------------------------------------------------------------------------
// Writes

interface EditContext {
  template: TemplateRow;
  columns: ColumnRow[];
  running: boolean;
}

/** The template, its live columns and whether a re-map is running on it: one batch. */
async function editContext(
  db: Db,
  view: TemplateView,
  templateId: string,
  intent: "columns" | "template",
): Promise<EditContext> {
  const [templateRows, columnRows, runningRows] = await db.batch([
    raw(
      db,
      sql`select wt.id, wt.name, wt.workspace_id, wt.project_id, wt.version
        from workflow_template wt where wt.id in (${oneVisible(view, templateId)})`,
    ),
    raw(
      db,
      sql`select c.id, c.template_id, c.name, c.category, c.color, c.icon, c.rank
        from workflow_column c where c.template_id = ${templateId} and c.removed_at is null
        order by c.rank, c.id`,
    ),
    runningMovesQuery(db, { templateId }),
  ]);
  const template = templateRows?.rows[0] as unknown as TemplateRow | undefined;
  if (!template) throw new AppError("NOT_FOUND");
  const scope = scopeOf(template);
  // Workspace admins see company templates but don't change them (spec Clarifications), and a
  // detached project's own columns are edited, never renamed or deleted (contracts).
  if (view.kind === "workspace" && scope === "company") throw new AppError("FORBIDDEN");
  if (intent === "template" && scope === "project") throw new AppError("FORBIDDEN");
  return {
    template,
    columns: (columnRows?.rows ?? []) as unknown as ColumnRow[],
    running: Number(runningRows?.rows[0]?.running ?? 0) === 1,
  };
}

/** True while the template is still at the version the editor loaded. */
function atVersion(templateId: string, version: number): RawBuilder<boolean> {
  return sql<boolean>`exists (select 1 from workflow_template
    where id = ${templateId} and version = ${version} and deleted_at is null)`;
}

/**
 * Runs `writes` (each guarded by the caller on `atVersion`), then bumps the version and reads the
 * template back, in one batch. The bump is last, so every write saw the same version.
 */
async function versionedWrite(
  d1: D1Database,
  view: TemplateView,
  ctx: EditContext,
  version: number,
  actor: Actor,
  writes: Compilable[],
  now: number,
): Promise<Template> {
  const db = getDb(d1);
  const results = await db.batch([
    ...writes,
    raw(
      db,
      sql`update workflow_template set version = version + 1, updated_at = ${now},
          updated_by = ${actor.userId}
        where id = ${ctx.template.id} and version = ${version} and deleted_at is null`,
    ),
    ...templateReads(db, view, sql`select ${ctx.template.id}`),
  ]);
  const template = toTemplates(view, results)[0];
  if (!template) throw new AppError("NOT_FOUND");
  if ((results[writes.length]?.changes ?? 0) === 0) {
    throw new AppError("TEMPLATE_CHANGED", { template });
  }
  return template;
}

function audit(
  view: TemplateView,
  ctx: EditContext,
  actor: Actor,
  action: AuditEntryInput["action"],
  details: Record<string, unknown>,
): AuditEntryInput {
  return {
    action,
    actor,
    target: { type: "template", id: ctx.template.id, snapshot: { name: ctx.template.name } },
    workspaceId: view.kind === "workspace" ? view.workspaceId : ctx.template.workspace_id,
    details,
  };
}

function isTemplateNameConflict(error: unknown): boolean {
  return String(error).includes("workflow_template_name_idx");
}

/** Creates a template as a copy of one the view can see (spec FR-010, Clarifications). */
export async function createTemplate(
  d1: D1Database,
  view: TemplateView,
  actor: Actor,
  input: { name: string; fromTemplateId: string },
): Promise<Template> {
  const db = getDb(d1);
  const source = await getTemplate(d1, view, input.fromTemplateId);
  if (source.scope === "project") throw new AppError("NOT_FOUND");
  if (view.kind === "company" && source.scope !== "company") throw new AppError("NOT_FOUND");
  const workspaceId = view.kind === "workspace" ? view.workspaceId : null;
  const id = newId();
  const now = Date.now();
  const ranks = freshRanks(source.columns.length);
  const room = sql`(select count(*) from workflow_template where project_id is null
    and deleted_at is null and workspace_id is ${workspaceId}) < ${MAX_TEMPLATES_PER_SCOPE}`;
  const created = sql<boolean>`exists (select 1 from workflow_template where id = ${id})`;
  let results: Rows[];
  try {
    results = await db.batch([
      raw(
        db,
        sql`insert into workflow_template
            (id, workspace_id, name, name_key, created_at, created_by, updated_at, updated_by)
          select ${id}, ${workspaceId}, ${input.name}, ${labelNameKey(input.name)}, ${now},
            ${actor.userId}, ${now}, ${actor.userId} where ${room}`,
      ),
      ...source.columns.map((c, i) =>
        raw(
          db,
          sql`insert into workflow_column
              (id, template_id, name, category, position, color, icon, rank)
            select ${newId()}, ${id}, ${c.name}, ${c.category}, ${i + 1}, ${c.color}, ${c.icon},
              ${ranks[i]} where ${created}`,
        ),
      ),
      auditWhen(
        d1,
        {
          action: "template.created",
          actor,
          target: { type: "template", id, snapshot: { name: input.name } },
          workspaceId,
          details: { from: { id: source.id, name: source.name } },
        },
        created,
      ),
      ...templateReads(db, view, sql`select ${id}`),
    ]);
  } catch (error) {
    if (isTemplateNameConflict(error))
      throw new AppError("TEMPLATE_NAME_TAKEN", { name: input.name });
    throw error;
  }
  const template = toTemplates(view, results)[0];
  if (!template) throw new AppError("TEMPLATE_LIMIT", { limit: MAX_TEMPLATES_PER_SCOPE });
  return template;
}

export async function renameTemplate(
  d1: D1Database,
  view: TemplateView,
  actor: Actor,
  templateId: string,
  input: { name: string; version: number },
): Promise<Template> {
  const db = getDb(d1);
  const ctx = await editContext(db, view, templateId, "template");
  if (ctx.template.name === input.name && ctx.template.version === input.version) {
    return getTemplate(d1, view, templateId);
  }
  const now = Date.now();
  const guard = atVersion(templateId, input.version);
  try {
    return await versionedWrite(
      d1,
      view,
      ctx,
      input.version,
      actor,
      [
        raw(
          db,
          sql`update workflow_template set name = ${input.name},
              name_key = ${labelNameKey(input.name)}
            where id = ${templateId} and ${guard}`,
        ),
        auditWhen(
          d1,
          audit(view, ctx, actor, "template.updated", {
            from: { name: ctx.template.name },
            to: { name: input.name },
          }),
          guard,
        ),
      ],
      now,
    );
  } catch (error) {
    if (isTemplateNameConflict(error))
      throw new AppError("TEMPLATE_NAME_TAKEN", { name: input.name });
    throw error;
  }
}

/** Soft-deletes a template nothing uses (spec FR-016). */
export async function deleteTemplate(
  d1: D1Database,
  view: TemplateView,
  actor: Actor,
  templateId: string,
): Promise<void> {
  const db = getDb(d1);
  const ctx = await editContext(db, view, templateId, "template");
  const [projectRows, defaultRows] = await db.batch([
    raw(
      db,
      sql`select p.key, p.name, p.workspace_id from project p where p.template_id = ${templateId}
        order by p.name limit 50`,
    ),
    raw(
      db,
      sql`select (select count(*) from project where template_id = ${templateId}) as projects,
          (select count(distinct workspace_id) from project where template_id = ${templateId})
            as workspaces,
          (coalesce((select default_template_id from deployment_settings where id = 1),
              ${STARTER_TEMPLATE_ID}) = ${templateId}
            or exists (select 1 from workspace_workflow where default_template_id = ${templateId}))
            as is_default`,
    ),
  ]);
  const counts = (defaultRows?.rows[0] ?? {}) as {
    projects?: number;
    workspaces?: number;
    is_default?: number;
  };
  const isDefault = Number(counts.is_default ?? 0) === 1;
  if (Number(counts.projects ?? 0) > 0 || isDefault) {
    // Company templates name counts only: other workspaces' projects stay private (FR-024).
    throw new AppError(
      "TEMPLATE_IN_USE",
      view.kind === "company"
        ? {
            projects: Number(counts.projects ?? 0),
            workspaces: Number(counts.workspaces ?? 0),
            isDefault,
          }
        : {
            projects: (projectRows?.rows ?? []).map((p) => ({ key: p.key, name: p.name })),
            isDefault,
          },
    );
  }
  const now = Date.now();
  // Re-checked at write time: a project or a default may have taken it since the read.
  const guard = sql<boolean>`not exists (select 1 from project where template_id = ${templateId})
    and not exists (select 1 from workspace_workflow where default_template_id = ${templateId})
    and coalesce((select default_template_id from deployment_settings where id = 1),
      ${STARTER_TEMPLATE_ID}) != ${templateId}`;
  const results = await db.batch([
    raw(
      db,
      sql`update workflow_template set deleted_at = ${now}, updated_at = ${now},
          updated_by = ${actor.userId}
        where id = ${templateId} and deleted_at is null and ${guard}`,
    ),
    auditWhen(d1, audit(view, ctx, actor, "template.deleted", {}), sql`changes() > 0`),
  ]);
  if ((results[0]?.changes ?? 0) === 0) throw new AppError("TEMPLATE_IN_USE", { isDefault: false });
}

export interface ColumnInput {
  name: string;
  category: StatusCategory;
  color?: ColorPreset;
  icon?: ColumnIcon;
}

/** The rank that puts a column right after `after` (`null`: first; undefined: last). */
function placeAfter(
  columns: ColumnRow[],
  after: string | null | undefined,
  moving?: string,
): { rank: string; renumber: { id: string; rank: string }[] } {
  const others = columns.filter((c) => c.id !== moving);
  const index =
    after === undefined
      ? others.length
      : after === null
        ? 0
        : others.findIndex((c) => c.id === after) + 1;
  if (after && index === 0) throw new AppError("VALIDATION_FAILED", { after });
  const before = others[index - 1]?.rank ?? null;
  const next = others[index]?.rank ?? null;
  const rank = rankBetween(before, next);
  if (rank !== null) return { rank, renumber: [] };
  // Neighbours share a key: renumber the whole template (at most 20 rows, research R4).
  const fresh = freshRanks(others.length + 1);
  const order = [
    ...others.slice(0, index).map((c) => c.id),
    "__new",
    ...others.slice(index).map((c) => c.id),
  ];
  return {
    rank: fresh[index] as string,
    renumber: order.flatMap((id, i) => (id === "__new" ? [] : [{ id, rank: fresh[i] as string }])),
  };
}

function renumberWrites(
  db: Db,
  renumber: { id: string; rank: string }[],
  guard: RawBuilder<boolean>,
) {
  return renumber.map((r) =>
    raw(db, sql`update workflow_column set rank = ${r.rank} where id = ${r.id} and ${guard}`),
  );
}

export async function addColumn(
  d1: D1Database,
  view: TemplateView,
  actor: Actor,
  templateId: string,
  input: ColumnInput & { after?: string | null; version: number },
): Promise<Template> {
  const db = getDb(d1);
  const ctx = await editContext(db, view, templateId, "columns");
  if (ctx.columns.length >= MAX_COLUMNS_PER_TEMPLATE) {
    throw new AppError("COLUMN_LIMIT", { limit: MAX_COLUMNS_PER_TEMPLATE });
  }
  const { rank, renumber } = placeAfter(ctx.columns, input.after);
  const guard = atVersion(templateId, input.version);
  const id = newId();
  return versionedWrite(
    d1,
    view,
    ctx,
    input.version,
    actor,
    [
      ...renumberWrites(db, renumber, guard),
      raw(
        db,
        sql`insert into workflow_column (id, template_id, name, category, position, color, icon, rank)
          select ${id}, ${templateId}, ${input.name}, ${input.category},
            (select coalesce(max(position), 0) + 1 from workflow_column where template_id = ${templateId}),
            ${input.color ?? DEFAULT_COLOR}, ${input.icon ?? DEFAULT_ICON[input.category]}, ${rank}
          where ${guard}`,
      ),
      auditWhen(
        d1,
        audit(view, ctx, actor, "template.column_added", {
          column: { id, name: input.name, category: input.category },
        }),
        guard,
      ),
    ],
    Date.now(),
  );
}

export interface ColumnPatch {
  name?: string;
  category?: StatusCategory;
  color?: ColorPreset;
  icon?: ColumnIcon;
  after?: string | null;
  version: number;
}

/**
 * Renames, recolours, re-icons, moves or re-categorises a column (spec FR-011–FR-013). A new
 * category re-counts the column's tasks in every linked project in the background.
 */
export async function updateColumn(
  d1: D1Database,
  view: TemplateView,
  actor: Actor,
  templateId: string,
  columnId: string,
  patch: ColumnPatch,
  via: ChangeVia,
): Promise<{ template: Template; movesStarted: boolean }> {
  const db = getDb(d1);
  const ctx = await editContext(db, view, templateId, "columns");
  const column = ctx.columns.find((c) => c.id === columnId);
  if (!column) throw new AppError("NOT_FOUND");
  const recategorise = patch.category !== undefined && patch.category !== column.category;
  const noChange =
    patch.after === undefined &&
    (["name", "category", "color", "icon"] as const).every(
      (k) => patch[k] === undefined || patch[k] === column[k],
    );
  // Nothing to save: no version bump, announcement or audit entry.
  if (noChange && ctx.template.version === patch.version) {
    return { template: await getTemplate(d1, view, templateId), movesStarted: false };
  }
  if (recategorise && ctx.running) throw new AppError("WORKFLOW_CHANGE_RUNNING");
  const guard = atVersion(templateId, patch.version);
  const writes: Compilable[] = [];
  let rank: string | null = null;
  if (patch.after !== undefined) {
    const placed = placeAfter(ctx.columns, patch.after, columnId);
    writes.push(...renumberWrites(db, placed.renumber, guard));
    rank = placed.rank;
  }
  writes.push(
    raw(
      db,
      sql`update workflow_column set name = coalesce(${patch.name ?? null}, name),
          category = coalesce(${patch.category ?? null}, category),
          color = coalesce(${patch.color ?? null}, color),
          icon = coalesce(${patch.icon ?? null}, icon),
          rank = coalesce(${rank}, rank)
        where id = ${columnId} and ${guard}`,
    ),
  );
  const now = Date.now();
  if (recategorise) {
    writes.push(
      startTemplateMoves(
        db,
        templateId,
        {
          fromColumnId: columnId,
          toColumnId: columnId,
          kind: "category",
          actorId: actor.userId,
          via,
        },
        now,
        patch.category,
        guard,
      ),
    );
  }
  const changed = Object.fromEntries(
    (["name", "category", "color", "icon"] as const)
      .filter((k) => patch[k] !== undefined && patch[k] !== column[k])
      .map((k) => [k, { from: column[k], to: patch[k] }]),
  );
  writes.push(
    auditWhen(
      d1,
      audit(view, ctx, actor, "template.column_updated", {
        column: { id: columnId, name: column.name },
        ...changed,
        ...(patch.after !== undefined ? { moved: true } : {}),
      }),
      guard,
    ),
  );
  const template = await versionedWrite(d1, view, ctx, patch.version, actor, writes, now);
  return { template, movesStarted: recategorise };
}

/**
 * Removes a column (spec FR-014, FR-015): soft-removed so history keeps its name (FR-023), with
 * its tasks moved to `targetColumnId` in the background, in every linked project.
 */
export async function removeColumn(
  d1: D1Database,
  view: TemplateView,
  actor: Actor,
  templateId: string,
  columnId: string,
  input: { targetColumnId?: string; version: number },
  via: ChangeVia,
): Promise<{ template: Template; movesStarted: boolean }> {
  const db = getDb(d1);
  const ctx = await editContext(db, view, templateId, "columns");
  const column = ctx.columns.find((c) => c.id === columnId);
  if (!column) throw new AppError("NOT_FOUND");
  if (ctx.columns.length <= 1) throw new AppError("LAST_COLUMN");
  const used = await db.k.executeQuery(
    sql<{ n: number }>`select count(*) as n from task where column_id = ${columnId}`.compile(db.k),
  );
  const hasTasks = Number(used.rows[0]?.n ?? 0) > 0;
  const target = input.targetColumnId
    ? ctx.columns.find((c) => c.id === input.targetColumnId && c.id !== columnId)
    : undefined;
  if (hasTasks && !input.targetColumnId) throw new AppError("COLUMN_TARGET_REQUIRED");
  if (input.targetColumnId && !target)
    throw new AppError("VALIDATION_FAILED", { targetColumnId: input.targetColumnId });
  if (hasTasks && ctx.running) throw new AppError("WORKFLOW_CHANGE_RUNNING");
  const guard = atVersion(templateId, input.version);
  const now = Date.now();
  const writes: Compilable[] = [
    raw(
      db,
      sql`update workflow_column set removed_at = ${now}, removed_by = ${actor.userId},
          replaced_by = ${target?.id ?? null}
        where id = ${columnId} and removed_at is null and ${guard}`,
    ),
  ];
  if (hasTasks && target) {
    writes.push(
      startTemplateMoves(
        db,
        templateId,
        {
          fromColumnId: columnId,
          toColumnId: target.id,
          kind: "removed",
          actorId: actor.userId,
          via,
        },
        now,
        undefined,
        guard,
      ),
    );
  }
  writes.push(
    auditWhen(
      d1,
      audit(view, ctx, actor, "template.column_removed", {
        column: { id: columnId, name: column.name },
        ...(target ? { movedTo: { id: target.id, name: target.name } } : {}),
      }),
      guard,
    ),
  );
  const template = await versionedWrite(d1, view, ctx, input.version, actor, writes, now);
  return { template, movesStarted: hasTasks };
}

/** What a column change would touch, for the confirmations (spec Communication). */
export async function columnUsage(
  d1: D1Database,
  view: TemplateView,
  templateId: string,
  columnId: string,
  category?: StatusCategory,
): Promise<{ tasks: number; projects: number; workspaces?: number; crossesDone: boolean }> {
  const db = getDb(d1);
  const [found, usage] = await db.batch([
    raw(
      db,
      sql`select c.category from workflow_column c
        where c.id = ${columnId} and c.template_id in (${oneVisible(view, templateId)})`,
    ),
    raw(
      db,
      sql`select count(*) as tasks, count(distinct project_id) as projects,
          count(distinct workspace_id) as workspaces
        from task where column_id = ${columnId} and ${inView(view, sql`workspace_id`)}`,
    ),
  ]);
  const current = found?.rows[0]?.category as StatusCategory | undefined;
  if (!current) throw new AppError("NOT_FOUND");
  const u = (usage?.rows[0] ?? {}) as { tasks?: number; projects?: number; workspaces?: number };
  return {
    tasks: Number(u.tasks ?? 0),
    projects: Number(u.projects ?? 0),
    ...(view.kind === "company" ? { workspaces: Number(u.workspaces ?? 0) } : {}),
    crossesDone: category !== undefined && isDoneCategory(category) !== isDoneCategory(current),
  };
}

// ---------------------------------------------------------------------------------------------
// Defaults and the detach lock

/** A workspace's default and lock (spec FR-009, FR-017, FR-022). */
export async function setWorkspaceWorkflow(
  d1: D1Database,
  workspaceId: string,
  actor: Actor,
  input: { defaultTemplateId?: string | null; allowDetach?: boolean },
): Promise<WorkflowSettings> {
  const db = getDb(d1);
  const view: TemplateView = { kind: "workspace", workspaceId };
  if (input.defaultTemplateId) {
    const chosen = await getTemplate(d1, view, input.defaultTemplateId).catch(() => null);
    if (!chosen || chosen.scope === "project") {
      throw new AppError("VALIDATION_FAILED", { defaultTemplateId: input.defaultTemplateId });
    }
  }
  const now = Date.now();
  const keepDefault = input.defaultTemplateId === undefined;
  const keepLock = input.allowDetach === undefined;
  const results = await db.batch([
    raw(
      db,
      // Not onto a template deleted since it was checked.
      sql`insert into workspace_workflow (workspace_id, default_template_id, allow_detach,
          updated_at, updated_by)
        select ${workspaceId}, ${input.defaultTemplateId ?? null}, ${input.allowDetach === false ? 0 : 1},
          ${now}, ${actor.userId}
        where ${input.defaultTemplateId ?? null} is null or exists (select 1 from workflow_template
          where id = ${input.defaultTemplateId ?? null} and deleted_at is null)
        on conflict (workspace_id) do update set
          default_template_id = case when ${keepDefault ? 1 : 0} = 1 then default_template_id
            else excluded.default_template_id end,
          allow_detach = case when ${keepLock ? 1 : 0} = 1 then allow_detach
            else excluded.allow_detach end,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ),
    auditWhen(
      d1,
      {
        action: "workflow.settings_changed",
        actor,
        target: { type: "workspace", id: workspaceId },
        workspaceId,
        details: input,
      },
      sql`1`,
    ),
    defaultsQuery(db, view),
  ]);
  return settingsFrom(results);
}

/** The company default (spec FR-009, FR-017): a company template. */
export async function setCompanyDefault(
  d1: D1Database,
  actor: Actor,
  templateId: string,
): Promise<{ defaultTemplateId: string }> {
  const db = getDb(d1);
  const chosen = await getTemplate(d1, { kind: "company" }, templateId).catch(() => null);
  if (!chosen) throw new AppError("VALIDATION_FAILED", { defaultTemplateId: templateId });
  await db.batch([
    raw(
      db,
      sql`update deployment_settings set default_template_id = ${templateId},
          updated_at = ${Date.now()}, updated_by = ${actor.userId}
        where id = 1 and exists (select 1 from workflow_template where id = ${templateId}
          and workspace_id is null and project_id is null and deleted_at is null)`,
    ),
    auditWhen(
      d1,
      {
        action: "workflow.settings_changed",
        actor,
        target: { type: "settings" },
        details: { defaultTemplateId: templateId },
      },
      sql`1`,
    ),
  ]);
  return { defaultTemplateId: templateId };
}

/** The template id a new project in this workspace gets when none is chosen (FR-019). */
export function workspaceDefaultSql(workspaceId: string): RawBuilder<string> {
  return sql<string>`coalesce(
    (select default_template_id from workspace_workflow where workspace_id = ${workspaceId}),
    (select default_template_id from deployment_settings where id = 1),
    ${STARTER_TEMPLATE_ID})`;
}
