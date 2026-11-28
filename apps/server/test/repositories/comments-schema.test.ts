/**
 * Feature 004 data-model.md: the database itself refuses a deleted comment with text, a live one
 * without, a negative comment count, and a second mention row for the same person.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { newId } from "../../src/lib/ids";
import { getDb } from "../../src/repositories/db";
import { createProject, createTask, team } from "../support/projects";

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Prepare laptop" });
  const row = (over: Record<string, unknown> = {}) => ({
    id: newId(),
    workspace_id: t.workspaceId,
    project_id: project.id,
    task_id: task.id,
    author_id: t.member.id,
    body: "Hello" as string | null,
    created_at: Date.now(),
    edited_at: null,
    deleted_at: null as number | null,
    deleted_by: null as string | null,
    ...over,
  });
  return { t, task, row, db: getDb(env.DB) };
}

describe("0004_comments.sql", () => {
  it("keeps text exactly while a comment isn't deleted", async () => {
    const { t, row, db } = await setup();
    await expect(db.k.insertInto("comment").values(row()).execute()).resolves.toBeDefined();
    await expect(
      db.k
        .insertInto("comment")
        .values(row({ deleted_at: Date.now(), deleted_by: t.admin.id }))
        .execute(),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.k
        .insertInto("comment")
        .values(row({ body: null }))
        .execute(),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.k
        .insertInto("comment")
        .values(row({ body: null, deleted_at: Date.now(), deleted_by: null }))
        .execute(),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.k
        .insertInto("comment")
        .values(row({ body: null, deleted_at: Date.now(), deleted_by: t.admin.id }))
        .execute(),
    ).resolves.toBeDefined();
  });

  it("never lets a task's comment count go below zero", async () => {
    const { task, db } = await setup();
    const fresh = await db.k
      .selectFrom("task")
      .select("comment_count")
      .where("id", "=", task.id)
      .executeTakeFirstOrThrow();
    expect(fresh.comment_count).toBe(0);
    await expect(
      db.k.updateTable("task").set({ comment_count: -1 }).where("id", "=", task.id).execute(),
    ).rejects.toThrow(/CHECK/);
  });

  it("stores one mention per person per comment", async () => {
    const { t, row, db } = await setup();
    const comment = row();
    await db.k.insertInto("comment").values(comment).execute();
    const mention = { comment_id: comment.id, user_id: t.admin.id, workspace_id: t.workspaceId };
    await db.k.insertInto("comment_mention").values(mention).execute();
    await expect(db.k.insertInto("comment_mention").values(mention).execute()).rejects.toThrow(
      /UNIQUE|PRIMARY/,
    );
  });
});
