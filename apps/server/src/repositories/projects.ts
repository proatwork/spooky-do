/**
 * Projects (feature 003 data-model.md `project`, `workflow_column`). Every function takes a
 * WorkspaceScope and filters by its workspace (constitution VI).
 */
import type { ChangeVia, ColorPreset, ColumnIcon, StatusCategory } from "@ppm/shared";
import { sql } from "kysely";
import { AppError } from "../http/errors";
import { newId } from "../lib/ids";
import { changeEventInsert, raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import { workspaceDefaultSql } from "./templates";

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string | null;
  templateId: string;
  showSubtasksOnBoard: boolean;
  nextTaskNumber: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  archivedBy: string | null;
  /** Feature 014: whether the project's public link is on. */
  publicLink: boolean;
}

export interface Column {
  id: string;
  name: string;
  category: StatusCategory;
  color: ColorPreset;
  icon: ColumnIcon;
}

/** What every column read returns (feature 009 contracts "Column"). */
export const COLUMN_FIELDS = ["id", "name", "category", "color", "icon"] as const;

const PROJECT_COLUMNS = [
  "id",
  "key",
  "name",
  "description",
  "template_id",
  "show_subtasks_on_board",
  "next_task_number",
  "created_by",
  "created_at",
  "updated_at",
  "archived_at",
  "archived_by",
] as const;

type ProjectDbRow = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  template_id: string;
  show_subtasks_on_board: 0 | 1;
  next_task_number: number;
  created_by: string;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
  archived_by: string | null;
};

/** A row as read by `projectQuery`, which adds `public_link` (feature 014 research R8). */
type ProjectReadRow = ProjectDbRow & { public_link?: number };

export function toProject(row: ProjectReadRow): Project {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    templateId: row.template_id,
    showSubtasksOnBoard: row.show_subtasks_on_board === 1,
    nextTaskNumber: row.next_task_number,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    archivedBy: row.archived_by,
    publicLink: row.public_link === 1,
  };
}

export function projectQuery(d1: D1Database, scope: WorkspaceScope) {
  return (
    getDb(d1)
      .k.selectFrom("project")
      .select(PROJECT_COLUMNS)
      // Feature 014 research R8: the header's "Public" badge, at no extra query.
      .select(sql<number>`public_token_hash is not null`.as("public_link"))
      .where("workspace_id", "=", scope.workspaceId)
  );
}

/** The project with this key in the scope's workspace, archived or not, or NOT_FOUND. */
export async function getProjectByKey(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
): Promise<Project> {
  const row = await projectQuery(d1, scope).where("key", "=", key.toUpperCase()).executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return toProject(row as ProjectDbRow);
}

/** A template's live columns in board order (feature 009 research R4, R6). */
export function columnsQuery(d1: D1Database, templateId: string) {
  return getDb(d1)
    .k.selectFrom("workflow_column")
    .select(COLUMN_FIELDS)
    .where("template_id", "=", templateId)
    .where("removed_at", "is", null)
    .orderBy("rank")
    .orderBy("id");
}

export async function getColumns(d1: D1Database, templateId: string): Promise<Column[]> {
  return (await columnsQuery(d1, templateId).execute()) as Column[];
}

/** A project and its columns in one batch (contracts budget 3 with session and access). */
export async function getProjectWithColumns(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
): Promise<{
  project: Project;
  columns: Column[];
  movingColumns: MovingColumn[];
  template: ProjectTemplate;
  taskCount: number;
}> {
  const db = getDb(d1);
  const upper = key.toUpperCase();
  const projectId = sql`(select id from project
    where workspace_id = ${scope.workspaceId} and key = ${upper})`;
  const [projectRows, columnRows, countRows, movingRows, templateRows] = await db.batch([
    projectQuery(d1, scope).where("key", "=", upper),
    db.k
      .selectFrom("workflow_column")
      .select(COLUMN_FIELDS)
      .where("template_id", "=", (eb) =>
        eb
          .selectFrom("project")
          .select("template_id")
          .where("workspace_id", "=", scope.workspaceId)
          .where("key", "=", upper),
      )
      .where("removed_at", "is", null)
      .orderBy("rank")
      .orderBy("id"),
    // Live tasks, for the archive confirmation (spec Communication).
    raw(
      db,
      sql`select count(*) as n from task t join project p on p.id = t.project_id
        where p.workspace_id = ${scope.workspaceId} and p.key = ${upper} and t.archived_at is null`,
    ),
    // Feature 009 research R6: columns this project is still emptying, shown before their target.
    raw(
      db,
      sql`select c.id, c.name, c.category, c.color, c.icon, m.to_column_id as moving_to
        from column_move m join workflow_column c on c.id = m.from_column_id
        where m.project_id = ${projectId} and m.to_column_id != m.from_column_id
        order by c.rank, c.id`,
    ),
    raw(
      db,
      sql`select wt.id, wt.name, wt.workspace_id, wt.project_id from workflow_template wt
        where wt.id = (select template_id from project where id = ${projectId})`,
    ),
  ]);
  const row = projectRows?.rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  const tpl = templateRows?.rows[0] as
    | { id: string; name: string; workspace_id: string | null; project_id: string | null }
    | undefined;
  return {
    project: toProject(row as unknown as ProjectDbRow),
    columns: (columnRows?.rows ?? []) as unknown as Column[],
    movingColumns: ((movingRows?.rows ?? []) as unknown as (Column & { moving_to: string })[]).map(
      ({ moving_to, ...c }) => ({ ...c, movingTo: moving_to }),
    ),
    template: {
      id: tpl?.id ?? "",
      name: tpl?.name ?? "",
      scope: tpl?.project_id ? "project" : tpl?.workspace_id ? "workspace" : "company",
    },
    taskCount: Number(countRows?.rows[0]?.n ?? 0),
  };
}

/** A column a project is still moving its tasks out of (feature 009 contracts "MovingColumn"). */
export interface MovingColumn extends Column {
  movingTo: string;
}

/** Which workflow a project follows (feature 009 contracts "Project"). */
export interface ProjectTemplate {
  id: string;
  name: string;
  scope: "company" | "workspace" | "project";
}

/** Refuses writes to an archived project (spec FR-029, contracts PROJECT_ARCHIVED). */
export function assertProjectWritable(project: Pick<Project, "archivedAt">): void {
  if (project.archivedAt !== null) throw new AppError("PROJECT_ARCHIVED");
}

export interface ProjectListItem extends Project {
  openTaskCount: number;
}

/** The workspace's projects, by name, with their open-task counts (research R7). One query. */
export async function listProjects(
  d1: D1Database,
  scope: WorkspaceScope,
  archived: boolean,
): Promise<ProjectListItem[]> {
  const rows = await projectQuery(d1, scope)
    .select((eb) =>
      eb
        .selectFrom("task")
        .select((t) => t.fn.countAll<number>().as("n"))
        .whereRef("task.project_id", "=", "project.id")
        .where("task.archived_at", "is", null)
        .where("task.status_category", "not in", ["done", "cancelled"])
        .as("open_task_count"),
    )
    .where("archived_at", archived ? "is not" : "is", null)
    .orderBy("name")
    .execute();
  return rows.map((r) => ({
    ...toProject(r as ProjectDbRow),
    openTaskCount: Number(r.open_task_count ?? 0),
  }));
}

/** Data-model.md `project.key` uniqueness, archived projects included (spec Edge Cases). */
export function isProjectKeyConflict(error: unknown): boolean {
  return String(error).includes("project.workspace_id, project.key");
}

/** Who already holds this key, for PROJECT_KEY_TAKEN's details. */
export async function projectNameForKey(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
): Promise<string | undefined> {
  const row = await projectQuery(d1, scope).where("key", "=", key).executeTakeFirst();
  return row?.name;
}

/**
 * Creates a project linked to a template (data-model.md `project.template_id`; 003 FR-003, 009
 * FR-019): the one chosen, if the workspace can use it, else the workspace's default. Its change
 * record goes in the same batch. A taken key throws PROJECT_KEY_TAKEN.
 */
export async function createProject(
  d1: D1Database,
  scope: WorkspaceScope,
  input: { name: string; key: string; description: string | null; templateId?: string },
  via: ChangeVia,
): Promise<{ project: Project; columns: Column[] }> {
  const db = getDb(d1);
  const now = Date.now();
  // A company or workspace template this workspace can use, never a detached project's own.
  const { rows: chosen } = await db.k.executeQuery(
    sql<{ id: string | null }>`select ${
      input.templateId === undefined
        ? workspaceDefaultSql(scope.workspaceId)
        : sql`(select wt.id from workflow_template wt where wt.id = ${input.templateId}
            and wt.deleted_at is null and wt.project_id is null
            and (wt.workspace_id is null or wt.workspace_id = ${scope.workspaceId}))`
    } as id`.compile(db.k),
  );
  const templateId = chosen[0]?.id;
  if (!templateId) throw new AppError("VALIDATION_FAILED", { templateId: input.templateId });
  const row: ProjectDbRow = {
    id: newId(),
    key: input.key,
    name: input.name,
    description: input.description,
    template_id: templateId,
    // Feature 005 research R13: new projects show subtasks; the column's SQL default stays 0.
    show_subtasks_on_board: 1,
    next_task_number: 1,
    created_by: scope.actor.userId,
    created_at: now,
    updated_at: now,
    archived_at: null,
    archived_by: null,
  };
  let columns: Column[] = [];
  try {
    const results = await db.batch([
      db.k.insertInto("project").values({ ...row, workspace_id: scope.workspaceId }),
      changeEventInsert(db, {
        workspaceId: scope.workspaceId,
        projectId: row.id,
        subject: { type: "project", id: row.id },
        action: "project.created",
        actorId: scope.actor.userId,
        via,
        changes: {
          key: row.key,
          name: row.name,
          description: row.description,
          showSubtasksOnBoard: row.show_subtasks_on_board === 1,
          templateId,
        },
        at: now,
      }),
      columnsQuery(d1, templateId),
    ]);
    columns = (results[2]?.rows ?? []) as unknown as Column[];
  } catch (error) {
    if (!isProjectKeyConflict(error)) throw error;
    const holder = await projectNameForKey(d1, scope, input.key);
    throw new AppError(
      "PROJECT_KEY_TAKEN",
      { key: input.key, projectName: holder },
      { key: input.key, project: holder ?? input.key },
    );
  }
  return { project: toProject(row), columns };
}

export interface ProjectPatch {
  name?: string | undefined;
  description?: string | null | undefined;
  showSubtasksOnBoard?: boolean | undefined;
}

/** Edits a project's name, description or board setting (spec FR-004). Never its key. */
export async function patchProject(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  patch: ProjectPatch,
  via: ChangeVia,
): Promise<Project> {
  const current = await getProjectByKey(d1, scope, key);
  assertProjectWritable(current);
  const set: { name?: string; description?: string | null; show_subtasks_on_board?: 0 | 1 } = {};
  const changes: Record<string, unknown> = {};
  if (patch.name !== undefined && patch.name !== current.name) {
    set.name = patch.name;
    changes.name = patch.name;
  }
  if (patch.description !== undefined && patch.description !== current.description) {
    set.description = patch.description;
    changes.description = patch.description;
  }
  if (
    patch.showSubtasksOnBoard !== undefined &&
    patch.showSubtasksOnBoard !== current.showSubtasksOnBoard
  ) {
    set.show_subtasks_on_board = patch.showSubtasksOnBoard ? 1 : 0;
    changes.showSubtasksOnBoard = patch.showSubtasksOnBoard;
  }
  if (Object.keys(set).length === 0) return current;
  const db = getDb(d1);
  const now = Date.now();
  const results = await db.batch([
    db.k
      .updateTable("project")
      .set({ ...set, updated_at: now })
      .where("id", "=", current.id)
      .where("archived_at", "is", null),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: current.id,
        subject: { type: "project", id: current.id },
        action: "project.updated",
        actorId: scope.actor.userId,
        via,
        changes,
        at: now,
      },
      sql`exists (select 1 from project where id = ${current.id} and updated_at = ${now})`,
    ),
    projectQuery(d1, scope).where("id", "=", current.id),
  ]);
  if (results[0]?.changes === 0) throw new AppError("PROJECT_ARCHIVED");
  return toProject(results[2]?.rows[0] as unknown as ProjectDbRow);
}

/**
 * Archives or restores a project (spec FR-005; workspace admins only, checked by the route). Task
 * rows aren't touched: they become read-only through the project's state.
 */
export async function setProjectArchived(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  archived: boolean,
  via: ChangeVia,
): Promise<{ project: Project; taskCount: number }> {
  const db = getDb(d1);
  const upper = key.toUpperCase();
  const [projectRows, countRows] = await db.batch([
    projectQuery(d1, scope).where("key", "=", upper),
    raw(
      db,
      sql`select count(*) as n from task t join project p on p.id = t.project_id
        where p.workspace_id = ${scope.workspaceId} and p.key = ${upper} and t.archived_at is null`,
    ),
  ]);
  const row = projectRows?.rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  const current = toProject(row as unknown as ProjectDbRow);
  const taskCount = Number(countRows?.rows[0]?.n ?? 0);
  if ((current.archivedAt !== null) === archived) return { project: current, taskCount };
  const now = Date.now();
  const results = await db.batch([
    db.k
      .updateTable("project")
      .set({
        archived_at: archived ? now : null,
        archived_by: archived ? scope.actor.userId : null,
        updated_at: now,
      })
      .where("id", "=", current.id)
      .where("archived_at", archived ? "is" : "is not", null),
    changeEventInsert(
      db,
      {
        workspaceId: scope.workspaceId,
        projectId: current.id,
        subject: { type: "project", id: current.id },
        action: archived ? "project.archived" : "project.restored",
        actorId: scope.actor.userId,
        via,
        changes: { taskCount },
        at: now,
      },
      sql`exists (select 1 from project where id = ${current.id} and updated_at = ${now})`,
    ),
    projectQuery(d1, scope).where("id", "=", current.id),
  ]);
  return { project: toProject(results[2]?.rows[0] as unknown as ProjectDbRow), taskCount };
}

/** Whether `projectId` is a project of the scope's workspace (the live hub's check). */
export async function projectIdInWorkspace(
  d1: D1Database,
  scope: WorkspaceScope,
  projectId: string,
): Promise<boolean> {
  return (
    (await projectQuery(d1, scope).where("id", "=", projectId).executeTakeFirst()) !== undefined
  );
}
