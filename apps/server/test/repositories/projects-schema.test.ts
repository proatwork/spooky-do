/**
 * Feature 003 data-model.md: the migration's CHECK lists equal the shared lists, and the starter
 * template is seeded with the fixed IDs research R13 promises.
 */
import { env } from "cloudflare:workers";
import { CHANGE_SUBJECTS, CHANGE_VIA, PRIORITIES, STATUS_CATEGORIES } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0003_projects_tasks.sql?raw";
import { getDb } from "../../src/repositories/db";

function checkList(column: string): string[] {
  const match = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`).exec(migration);
  if (!match) throw new Error(`No CHECK list for ${column}`);
  return [...(match[1] as string).matchAll(/'([^']+)'/g)].map((m) => m[1] as string);
}

describe("0003_projects_tasks.sql", () => {
  it("allows exactly the shared status categories, in columns and tasks", () => {
    expect(checkList("category")).toEqual([...STATUS_CATEGORIES]);
    expect(checkList("status_category")).toEqual([...STATUS_CATEGORIES]);
  });

  it("allows exactly the shared priorities, subjects and channels", () => {
    expect(checkList("priority")).toEqual([...PRIORITIES]);
    expect(checkList("subject_type")).toEqual([...CHANGE_SUBJECTS]);
    expect(checkList("via")).toEqual([...CHANGE_VIA]);
  });

  it("leaves change_event.action without a CHECK (research R8)", () => {
    expect(migration).not.toMatch(/check \(action in/);
  });

  it("seeds the starter template: To Do, In Progress, Done", async () => {
    const db = getDb(env.DB);
    const template = await db.k
      .selectFrom("workflow_template")
      .selectAll()
      .where("id", "=", "wft_starter")
      .executeTakeFirstOrThrow();
    expect(template).toMatchObject({ workspace_id: null, name: "Starter" });
    const columns = await db.k
      .selectFrom("workflow_column")
      .select(["id", "name", "category", "position", "color"])
      .where("template_id", "=", "wft_starter")
      .orderBy("position")
      .execute();
    expect(columns).toEqual([
      { id: "wfc_todo", name: "To Do", category: "todo", position: 1, color: "neutral" },
      {
        id: "wfc_in_progress",
        name: "In Progress",
        category: "in_progress",
        position: 2,
        color: "neutral",
      },
      { id: "wfc_done", name: "Done", category: "done", position: 3, color: "neutral" },
    ]);
  });
});
