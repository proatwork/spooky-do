/**
 * Projects (feature 003 data-model.md `project`, `workflow_column`). Every function takes a
 * WorkspaceScope and filters by its workspace (constitution VI).
 */
import type { StatusCategory } from "@ppm/shared";
import { AppError } from "../http/errors";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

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
}

export interface Column {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
}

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
  show_subtasks_on_board: number;
  next_task_number: number;
  created_by: string;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
  archived_by: string | null;
};

export function toProject(row: ProjectDbRow): Project {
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
  };
}

export function projectQuery(d1: D1Database, scope: WorkspaceScope) {
  return getDb(d1)
    .k.selectFrom("project")
    .select(PROJECT_COLUMNS)
    .where("workspace_id", "=", scope.workspaceId);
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

export function columnsQuery(d1: D1Database, templateId: string) {
  return getDb(d1)
    .k.selectFrom("workflow_column")
    .select(["id", "name", "category", "color"])
    .where("template_id", "=", templateId)
    .orderBy("position");
}

export async function getColumns(d1: D1Database, templateId: string): Promise<Column[]> {
  return (await columnsQuery(d1, templateId).execute()) as Column[];
}

/** Refuses writes to an archived project (spec FR-029, contracts PROJECT_ARCHIVED). */
export function assertProjectWritable(project: Pick<Project, "archivedAt">): void {
  if (project.archivedAt !== null) throw new AppError("PROJECT_ARCHIVED");
}
