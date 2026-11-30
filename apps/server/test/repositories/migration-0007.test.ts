/**
 * Feature 009 migration (data-model.md): the audit rebuild keeps every row and index and accepts
 * the template and label actions; the CHECK lists equal the shared lists; the starter is
 * backfilled as the company default; names are unique per scope. Every test file starts fully
 * migrated, so the rebuild is re-run here on rows written before it.
 */

import { env } from "cloudflare:workers";
import { COLOR_PRESETS, COLUMN_MOVE_KINDS, DEFAULT_ICON, STARTER_TEMPLATE_ID } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0007_labels_workflows.sql?raw";
import { newId } from "../../src/lib/ids";
import { AUDIT_ACTIONS } from "../../src/repositories/audit";
import { createUser } from "../support/fixtures";
import { team } from "../support/projects";

function statements(sql: string): string[] {
  const code = sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  return code
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function auditRebuild(): string[] {
  return statements(migration.slice(migration.indexOf("-- [OWN] audit_log_entry")));
}

async function checkList(table: string, column: string): Promise<string[]> {
  const row = await env.DB.prepare(
    "select sql from sqlite_master where type = 'table' and name = ?",
  )
    .bind(table)
    .first<{ sql: string }>();
  const m = new RegExp(`\\b${column}\\b[^,]*?\\bin\\s*\\(([^)]*)\\)`, "s").exec(row?.sql ?? "");
  return [...(m?.[1] ?? "").matchAll(/'([^']+)'/g)].map((x) => x[1] as string);
}

describe("0007_labels_workflows.sql", () => {
  it("rebuilds the audit log with every row and index, and accepts the new actions", async () => {
    const insert = (action: string, target = "user") =>
      env.DB.prepare(
        "insert into audit_log_entry (id, at, actor_snapshot, action, target_type) values (?, ?, '{}', ?, ?)",
      ).bind(newId(), Date.now(), action, target);
    await env.DB.batch([insert("deployment.claimed"), insert("email.tested", "email")]);
    const count = async () =>
      (await env.DB.prepare("select count(*) as n from audit_log_entry").first<{ n: number }>())?.n;
    const before = await count();

    await env.DB.batch(auditRebuild().map((s) => env.DB.prepare(s)));

    expect(await count()).toBe(before);
    const { results: indexes } = await env.DB.prepare(
      "select name from sqlite_master where type = 'index' and tbl_name = 'audit_log_entry' and sql is not null order by name",
    ).all<{ name: string }>();
    expect(indexes.map((i) => i.name)).toEqual([
      "audit_log_entry_at_idx",
      "audit_log_entry_workspace_at_idx",
    ]);
    await insert("template.column_removed", "template").run();
    await insert("label.deleted", "label").run();
    await expect(insert("template.exploded", "template").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
    await expect(insert("label.deleted", "sticker").run()).rejects.toThrow(
      /CHECK constraint failed/,
    );
    // Every action up to 009's; 0009 rebuilds the table again and owns the full list.
    const through009 = AUDIT_ACTIONS.slice(0, AUDIT_ACTIONS.indexOf("label.deleted") + 1);
    expect(new Set(await checkList("audit_log_entry", "action"))).toEqual(new Set(through009));
  });

  it("keeps the CHECK lists equal to the shared lists", async () => {
    expect(await checkList("label", "color")).toEqual([...COLOR_PRESETS]);
    expect(await checkList("column_move", "kind")).toEqual([...COLUMN_MOVE_KINDS]);
  });

  it("backfills the starter as an ordinary company template, ranked and with icons", async () => {
    const template = await env.DB.prepare(
      "select workspace_id, project_id, name_key, version, deleted_at from workflow_template where id = ?",
    )
      .bind(STARTER_TEMPLATE_ID)
      .first();
    expect(template).toEqual({
      workspace_id: null,
      project_id: null,
      name_key: "starter",
      version: 1,
      deleted_at: null,
    });
    const { results: columns } = await env.DB.prepare(
      "select name, category, icon, rank, removed_at from workflow_column where template_id = ? order by rank, id",
    )
      .bind(STARTER_TEMPLATE_ID)
      .all<{ name: string; category: keyof typeof DEFAULT_ICON; icon: string; rank: string }>();
    expect(columns.map((c) => [c.name, c.rank])).toEqual([
      ["To Do", "a0"],
      ["In Progress", "a1"],
      ["Done", "a2"],
    ]);
    for (const c of columns) expect(c.icon).toBe(DEFAULT_ICON[c.category]);
    const settings = await env.DB.prepare(
      "select default_template_id from deployment_settings where id = 1",
    ).first();
    // Null reads as the starter (data-model.md `deployment_settings.default_template_id`).
    expect(settings).toEqual({ default_template_id: null });
  });

  it("keeps label names unique per workspace, by name key", async () => {
    const t = await team();
    const other = await team();
    const now = Date.now();
    const insert = (workspaceId: string, name: string, key: string, color = "neutral") =>
      env.DB.prepare(
        "insert into label (id, workspace_id, name, name_key, color, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(newId(), workspaceId, name, key, color, t.admin.id, now, now)
        .run();
    await insert(t.workspaceId, "Bug", "bug");
    await expect(insert(t.workspaceId, "BUG", "bug")).rejects.toThrow(/UNIQUE/);
    await insert(other.workspaceId, "Bug", "bug");
    await expect(insert(t.workspaceId, "Red", "red", "red")).rejects.toThrow(
      /CHECK constraint failed/,
    );
    await expect(insert(t.workspaceId, "", "")).rejects.toThrow(/CHECK constraint failed/);
  });

  it("keeps live template names unique per scope only", async () => {
    const t = await team();
    const user = await createUser();
    const insert = (workspaceId: string | null, name: string, deletedAt: number | null = null) =>
      env.DB.prepare(
        "insert into workflow_template (id, workspace_id, name, name_key, created_at, created_by, deleted_at) values (?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(newId(), workspaceId, name, name.toLowerCase(), Date.now(), user.id, deletedAt)
        .run();
    // A company template may share a workspace template's name.
    await insert(t.workspaceId, "Starter");
    await expect(insert(null, "starter")).rejects.toThrow(/UNIQUE/);
    await insert(t.workspaceId, "Delivery");
    await expect(insert(t.workspaceId, "DELIVERY")).rejects.toThrow(/UNIQUE/);
    // Deleted templates free their name.
    await insert(t.workspaceId, "Old", Date.now());
    await insert(t.workspaceId, "Old");
  });

  it("allows one pending move per column per project", async () => {
    const t = await team();
    const project = await env.DB.prepare(
      "insert into project (id, workspace_id, key, name, template_id, created_by, created_at, updated_at) values (?, ?, 'MOV', 'Moves', ?, ?, 0, 0) returning id",
    )
      .bind(newId(), t.workspaceId, STARTER_TEMPLATE_ID, t.admin.id)
      .first<{ id: string }>();
    const move = (kind = "removed") =>
      env.DB.prepare(
        "insert into column_move (id, project_id, from_column_id, to_column_id, kind, actor_id, via, created_at) values (?, ?, 'wfc_todo', 'wfc_done', ?, ?, 'app', 0)",
      )
        .bind(newId(), project?.id, kind, t.admin.id)
        .run();
    await expect(move("vanished")).rejects.toThrow(/CHECK constraint failed/);
    await move();
    await expect(move()).rejects.toThrow(/UNIQUE/);
  });
});
