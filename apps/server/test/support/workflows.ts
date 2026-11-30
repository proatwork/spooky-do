/** Feature 009 test helpers: templates and columns written directly, for tests below the API. */
import { env } from "cloudflare:workers";
import { DEFAULT_ICON, freshRanks, labelNameKey, type StatusCategory } from "@ppm/shared";
import { newId } from "../../src/lib/ids";

export interface SeedColumn {
  id: string;
  name: string;
  category: StatusCategory;
}

/**
 * A workspace template with the given columns, in order. Returns its id and the columns' ids.
 * `workspaceId: null` makes a company template.
 */
export async function seedTemplate(
  workspaceId: string | null,
  columns: { name: string; category: StatusCategory }[],
  name = `Template ${newId().slice(-6)}`,
): Promise<{ id: string; columns: SeedColumn[] }> {
  const id = newId();
  const ranks = freshRanks(columns.length);
  const seeded = columns.map((c) => ({ id: newId(), ...c }));
  await env.DB.batch([
    env.DB.prepare(
      "insert into workflow_template (id, workspace_id, name, name_key, created_at, updated_at) values (?, ?, ?, ?, ?, ?)",
    ).bind(id, workspaceId, name, labelNameKey(name), Date.now(), Date.now()),
    ...seeded.map((c, i) =>
      env.DB.prepare(
        "insert into workflow_column (id, template_id, name, category, position, color, icon, rank) values (?, ?, ?, ?, ?, 'neutral', ?, ?)",
      ).bind(c.id, id, c.name, c.category, i + 1, DEFAULT_ICON[c.category], ranks[i]),
    ),
  ]);
  return { id, columns: seeded };
}

/** Points a project at a template (what creating with `templateId` does, before US6). */
export async function linkProject(projectId: string, templateId: string): Promise<void> {
  await env.DB.prepare("update project set template_id = ? where id = ?")
    .bind(templateId, projectId)
    .run();
}

/** Marks a column removed, as removing it does. */
export async function removeColumnRow(columnId: string, replacedBy: string | null = null) {
  await env.DB.prepare("update workflow_column set removed_at = ?, replaced_by = ? where id = ?")
    .bind(Date.now(), replacedBy, columnId)
    .run();
}

/** A pending move of a project's tasks out of a column, as the re-map work list holds it. */
export async function pendingMove(
  projectId: string,
  fromColumnId: string,
  toColumnId: string,
  actorId: string,
  kind: "removed" | "category" | "detached" | "linked" = "removed",
): Promise<void> {
  await env.DB.prepare(
    "insert into column_move (id, project_id, from_column_id, to_column_id, kind, actor_id, via, created_at) values (?, ?, ?, ?, ?, ?, 'app', ?)",
  )
    .bind(newId(), projectId, fromColumnId, toColumnId, kind, actorId, Date.now())
    .run();
}

/** Drains every pending move, as the `ppm-workflow` consumer would (it may run too; moves are guarded). */
export async function settleMoves(): Promise<void> {
  const { processChunk } = await import("../../src/repositories/workflow-moves");
  for (let i = 0; i < 10_000; i++) {
    const result = await processChunk(env.DB, Date.now());
    if (result.kind === "idle") return;
  }
  throw new Error("moves never settled");
}
