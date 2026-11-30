/**
 * Labels (feature 009 data-model.md `label`, `task_label`; research R1). Labels belong to one
 * workspace and every function filters by the scope's workspace (constitution VI). Limits are
 * guarded inside the write, so concurrent adds can't pass them.
 */
import {
  type ChangeVia,
  type ColorPreset,
  DEFAULT_COLOR,
  labelNameKey,
  MAX_LABELS_PER_TASK,
  MAX_LABELS_PER_WORKSPACE,
} from "@ppm/shared";
import { sql } from "kysely";
import { AppError } from "../http/errors";
import { newId } from "../lib/ids";
import { auditWhen } from "./audit";
import { raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import {
  assertWritable,
  fromReadBack,
  guardedChange,
  liveTask,
  readBack,
  type Task,
} from "./tasks";

export interface Label {
  id: string;
  name: string;
  color: ColorPreset;
}

export interface LabelWithCount extends Label {
  taskCount: number;
}

interface LabelRow {
  id: string;
  name: string;
  color: ColorPreset;
}

const toLabel = (row: LabelRow): Label => ({ id: row.id, name: row.name, color: row.color });

function isNameConflict(error: unknown): boolean {
  return String(error).includes("label.workspace_id, label.name_key");
}

/** The workspace's labels by name, each with how many live tasks have it (spec FR-007). */
export async function listLabels(d1: D1Database, scope: WorkspaceScope): Promise<LabelWithCount[]> {
  const db = getDb(d1);
  const { rows } = await db.k.executeQuery(
    sql<LabelRow & { task_count: number }>`select l.id, l.name, l.color,
        (select count(*) from task_label tl join task t on t.id = tl.task_id
          where tl.label_id = l.id and t.archived_at is null) as task_count
      from label l where l.workspace_id = ${scope.workspaceId}
      order by l.name_key, l.id`.compile(db.k),
  );
  return rows.map((r) => ({ ...toLabel(r), taskCount: Number(r.task_count) }));
}

/** Creates a label (spec FR-001, FR-002, FR-006). */
export async function createLabel(
  d1: D1Database,
  scope: WorkspaceScope,
  input: { name: string; color?: ColorPreset },
): Promise<Label> {
  const db = getDb(d1);
  const now = Date.now();
  const id = newId();
  let rows: LabelRow[];
  try {
    ({ rows } = await db.k.executeQuery(
      sql<LabelRow>`insert into label
          (id, workspace_id, name, name_key, color, created_by, created_at, updated_at)
        select ${id}, ${scope.workspaceId}, ${input.name}, ${labelNameKey(input.name)},
          ${input.color ?? DEFAULT_COLOR}, ${scope.actor.userId}, ${now}, ${now}
        where (select count(*) from label where workspace_id = ${scope.workspaceId})
          < ${MAX_LABELS_PER_WORKSPACE}
        returning id, name, color`.compile(db.k),
    ));
  } catch (error) {
    if (isNameConflict(error))
      throw new AppError("LABEL_NAME_TAKEN", { name: input.name }, { name: input.name });
    throw error;
  }
  const row = rows[0];
  if (!row) throw new AppError("LABEL_LIMIT", { limit: MAX_LABELS_PER_WORKSPACE });
  return toLabel(row);
}

/** Renames or recolours a label (spec FR-003). History keeps the old name (research R1). */
export async function updateLabel(
  d1: D1Database,
  scope: WorkspaceScope,
  labelId: string,
  patch: { name?: string; color?: ColorPreset },
): Promise<Label> {
  const db = getDb(d1);
  let rows: LabelRow[];
  try {
    ({ rows } = await db.k.executeQuery(
      sql<LabelRow>`update label set
          name = coalesce(${patch.name ?? null}, name),
          name_key = coalesce(${patch.name === undefined ? null : labelNameKey(patch.name)}, name_key),
          color = coalesce(${patch.color ?? null}, color),
          updated_at = ${Date.now()}
        where id = ${labelId} and workspace_id = ${scope.workspaceId}
        returning id, name, color`.compile(db.k),
    ));
  } catch (error) {
    if (isNameConflict(error))
      throw new AppError("LABEL_NAME_TAKEN", { name: patch.name }, { name: patch.name });
    throw error;
  }
  const row = rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  return toLabel(row);
}

/**
 * Deletes a label and takes it off every task (spec FR-003), recorded in the audit log rather than
 * on each task (research R1). Returns how many tasks had it.
 */
export async function deleteLabel(
  d1: D1Database,
  scope: WorkspaceScope,
  labelId: string,
): Promise<{ removedFrom: number }> {
  const db = getDb(d1);
  const { rows } = await db.k.executeQuery(
    sql<LabelRow & { uses: number }>`select l.id, l.name, l.color,
        (select count(*) from task_label where label_id = l.id) as uses
      from label l where l.id = ${labelId} and l.workspace_id = ${scope.workspaceId}`.compile(db.k),
  );
  const label = rows[0];
  if (!label) throw new AppError("NOT_FOUND");
  const removedFrom = Number(label.uses);
  // The audit entry first, while the label still exists: a second delete racing this one writes
  // none (its label is already gone when its batch runs).
  const results = await db.batch([
    auditWhen(
      d1,
      {
        action: "label.deleted",
        actor: scope.actor,
        target: { type: "label", id: labelId, snapshot: { name: label.name, color: label.color } },
        workspaceId: scope.workspaceId,
        details: { removedFrom },
      },
      sql`exists (select 1 from label where id = ${labelId})`,
    ),
    db.k.deleteFrom("task_label").where("label_id", "=", labelId),
    db.k.deleteFrom("label").where("id", "=", labelId),
  ]);
  if ((results[2]?.changes ?? 1) === 0) throw new AppError("NOT_FOUND");
  return { removedFrom };
}

interface AttachContext {
  id: string;
  project_id: string;
  archived_at: number | null;
  project_archived_at: number | null;
  label_id: string | null;
  label_name: string | null;
  label_color: ColorPreset | null;
  has_label: 0 | 1;
}

/** The task, the label in the same workspace, and whether the task has it: one query. */
async function attachContext(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  labelId: string,
): Promise<AttachContext & { label_id: string; label_name: string; label_color: ColorPreset }> {
  const db = getDb(d1);
  const { rows } = await db.k.executeQuery(
    sql<AttachContext>`select t.id, t.project_id, t.archived_at,
        p.archived_at as project_archived_at,
        l.id as label_id, l.name as label_name, l.color as label_color,
        exists (select 1 from task_label tl where tl.task_id = t.id and tl.label_id = ${labelId})
          as has_label
      from task t join project p on p.id = t.project_id
      left join label l on l.id = ${labelId} and l.workspace_id = t.workspace_id
      where t.workspace_id = ${scope.workspaceId} and p.key = ${ref.key}
        and t.number = ${ref.number}`.compile(db.k),
  );
  const ctx = rows[0];
  if (!ctx?.label_id || !ctx.label_name || !ctx.label_color) {
    throw new AppError("NOT_FOUND");
  }
  assertWritable({ archivedAt: ctx.archived_at, projectArchivedAt: ctx.project_archived_at });
  return ctx as AttachContext & {
    label_id: string;
    label_name: string;
    label_color: ColorPreset;
  };
}

/**
 * Adds a label to a task (spec FR-002, FR-005, FR-006). Adding one it already has changes
 * nothing. The insert, the task's update time, the event and the read-back are one batch.
 */
export async function attachLabel(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  labelId: string,
  via: ChangeVia,
): Promise<{ task: Task; changed: boolean }> {
  const db = getDb(d1);
  const ctx = await attachContext(d1, scope, ref, labelId);
  if (ctx.has_label === 1) {
    return { task: fromReadBack(await db.batch(readBack(db, scope, ctx.id))), changed: false };
  }
  const now = Date.now();
  const added = sql`exists (select 1 from task_label where task_id = ${ctx.id}
    and label_id = ${labelId} and added_at = ${now} and added_by = ${scope.actor.userId})`;
  const results = await db.batch([
    raw(
      db,
      sql`insert or ignore into task_label (task_id, label_id, added_by, added_at)
        select ${ctx.id}, ${labelId}, ${scope.actor.userId}, ${now}
        where ${liveTask(ctx.id)}
          and exists (select 1 from label where id = ${labelId}
            and workspace_id = ${scope.workspaceId})
          and (select count(*) from task_label where task_id = ${ctx.id}) < ${MAX_LABELS_PER_TASK}`,
    ),
    raw(
      db,
      sql`update task set updated_by = ${scope.actor.userId}, updated_at = ${now}
        where id = ${ctx.id} and ${added}`,
    ),
    guardedChange(db, added, {
      workspaceId: scope.workspaceId,
      projectId: ctx.project_id,
      subject: { type: "task", id: ctx.id },
      action: "label.attached",
      actorId: scope.actor.userId,
      via,
      changes: { labelId, name: ctx.label_name, color: ctx.label_color },
      at: now,
    }),
    ...readBack(db, scope, ctx.id),
  ]);
  const task = fromReadBack(results);
  if ((results[0]?.changes ?? 0) === 0) {
    // Someone else added it at the same moment, the task is full, or the label or task went
    // away since the read: say which.
    if (task.labelIds.includes(labelId)) return { task, changed: false };
    if (task.labelIds.length >= MAX_LABELS_PER_TASK) {
      throw new AppError("TASK_LABEL_LIMIT", { limit: MAX_LABELS_PER_TASK });
    }
    if (task.archivedAt !== null) throw new AppError("PROJECT_ARCHIVED");
    throw new AppError("NOT_FOUND");
  }
  return { task, changed: true };
}

/** Takes a label off a task (spec FR-002, FR-005). Removing one it lacks changes nothing. */
export async function detachLabel(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  labelId: string,
  via: ChangeVia,
): Promise<{ task: Task; changed: boolean }> {
  const db = getDb(d1);
  const ctx = await attachContext(d1, scope, ref, labelId);
  if (ctx.has_label === 0) {
    return { task: fromReadBack(await db.batch(readBack(db, scope, ctx.id))), changed: false };
  }
  const now = Date.now();
  const results = await db.batch([
    raw(
      db,
      sql`delete from task_label where task_id = ${ctx.id} and label_id = ${labelId}
        and ${liveTask(ctx.id)}`,
    ),
    // `changes()` is the delete's: only a removal that happened moves the task's time.
    raw(
      db,
      sql`update task set updated_by = ${scope.actor.userId}, updated_at = ${now}
        where id = ${ctx.id} and changes() > 0`,
    ),
    guardedChange(
      db,
      sql`exists (select 1 from task where id = ${ctx.id} and updated_at = ${now}
        and updated_by = ${scope.actor.userId})
        and not exists (select 1 from task_label where task_id = ${ctx.id}
          and label_id = ${labelId})`,
      {
        workspaceId: scope.workspaceId,
        projectId: ctx.project_id,
        subject: { type: "task", id: ctx.id },
        action: "label.detached",
        actorId: scope.actor.userId,
        via,
        changes: { labelId, name: ctx.label_name, color: ctx.label_color },
        at: now,
      },
    ),
    ...readBack(db, scope, ctx.id),
  ]);
  return { task: fromReadBack(results), changed: (results[0]?.changes ?? 0) > 0 };
}
