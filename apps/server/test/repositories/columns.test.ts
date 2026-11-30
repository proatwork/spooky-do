/**
 * Feature 009 columns everywhere (research R3 "Joins", R4, R6): columns come in rank order with
 * their icons, removed ones are hidden and refuse tasks, columns being emptied stay readable,
 * history keeps the names of removed columns, and a move can't count a task twice while its
 * category changes.
 */

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, json, req } from "../support/fixtures";
import { type ApiTask, columnTasks, createProject, createTask, team } from "../support/projects";
import { linkProject, pendingMove, removeColumnRow, seedTemplate } from "../support/workflows";

async function projectRead(t: Awaited<ReturnType<typeof team>>, key: string) {
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}`, { cookie: t.member.cookie }),
  );
  expect(res.status).toBe(200);
  return json<{ columns: { id: string; name: string; icon: string; color: string }[] }>(res);
}

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const template = await seedTemplate(t.workspaceId, [
    { name: "Backlog", category: "backlog" },
    { name: "Doing", category: "in_progress" },
    { name: "Review", category: "in_progress" },
    { name: "Done", category: "done" },
  ]);
  await linkProject(project.id, template.id);
  const [backlog, doing, review, done] = template.columns as [
    (typeof template.columns)[0],
    (typeof template.columns)[0],
    (typeof template.columns)[0],
    (typeof template.columns)[0],
  ];
  return { t, project, template, backlog, doing, review, done };
}

describe("columns in feature 009", () => {
  it("come in rank order with their icons and colours", async () => {
    const { t, project, template } = await setup();
    // "Z…" sorts before "a…": the first two move to the front, swapped.
    const [a, b] = template.columns;
    await env.DB.batch([
      env.DB.prepare("update workflow_column set rank = 'Zz' where id = ?").bind(a?.id),
      env.DB.prepare("update workflow_column set rank = 'Zy' where id = ?").bind(b?.id),
    ]);
    const { columns } = await projectRead(t, project.key);
    expect(columns.map((c) => c.name)).toEqual(["Doing", "Backlog", "Review", "Done"]);
    expect(columns.find((c) => c.name === "Backlog")).toMatchObject({
      icon: "circle-dashed",
      color: "neutral",
    });
  });

  it("hide removed columns, and refuse new tasks and moves into them", async () => {
    const { t, project, review, doing } = await setup();
    const task = await createTask(t, project.key, { title: "Draft", columnId: doing.id });
    await removeColumnRow(review.id, doing.id);
    const { columns } = await projectRead(t, project.key);
    expect(columns.map((c) => c.name)).not.toContain("Review");

    const create = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/tasks`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { title: "Late", columnId: review.id },
      }),
    );
    expect(create.status).toBe(409);
    expect((await json<{ code: string }>(create)).code).toBe("COLUMN_REMOVING");
    const move = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: review.id },
      }),
    );
    expect(move.status).toBe(409);
    expect((await json<{ code: string }>(move)).code).toBe("COLUMN_REMOVING");
  });

  it("put new tasks without a column in the first live column", async () => {
    const { t, project, backlog } = await setup();
    await removeColumnRow(backlog.id);
    const task = await createTask(t, project.key, { title: "Where" });
    const { columns } = await projectRead(t, project.key);
    expect(task.columnId).toBe(columns[0]?.id);
    expect(columns[0]?.name).toBe("Doing");
  });

  it("keep a column being emptied readable, and refuse drops into it", async () => {
    const { t, project, review, done } = await setup();
    const task = await createTask(t, project.key, { title: "In review", columnId: review.id });
    await removeColumnRow(review.id, done.id);
    await pendingMove(project.id, review.id, done.id, t.admin.id);
    const read = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key}`, { cookie: t.viewer.cookie }),
    );
    const body = await json<{
      columns: { name: string }[];
      movingColumns: { id: string; name: string; movingTo: string }[];
      template: { id: string; scope: string };
    }>(read);
    expect(body.movingColumns).toEqual([
      expect.objectContaining({ id: review.id, name: "Review", movingTo: done.id }),
    ]);
    expect(body.columns.map((c) => c.name)).not.toContain("Review");
    expect(body.template.scope).toBe("workspace");
    // The template editor shows it too, until the move finishes (FR-014).
    const editor = await call(
      req(`/api/workspaces/${t.workspaceId}/templates/${body.template.id}`, {
        cookie: t.viewer.cookie,
      }),
    );
    const { template } = await json<{
      template: { movingColumns: { id: string; movingTo: string }[] };
    }>(editor);
    expect(template.movingColumns).toEqual([
      expect.objectContaining({ id: review.id, movingTo: done.id }),
    ]);
    const tasks: ApiTask[] = await columnTasks(t, project.key, review.id);
    expect(tasks.map((x) => x.ref)).toEqual([task.ref]);
    const other = await createTask(t, project.key, { title: "Other", columnId: done.id });
    const move = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${other.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: review.id },
      }),
    );
    expect((await json<{ code: string }>(move)).code).toBe("COLUMN_REMOVING");
    // Dragging out of it still works.
    const out = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: done.id },
      }),
    );
    expect(out.status).toBe(200);
  });

  it("refuse column pages of another project's or template's columns", async () => {
    const { t, project } = await setup();
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/columns/wfc_todo/tasks`, {
        cookie: t.member.cookie,
      }),
    );
    expect(res.status).toBe(404);
  });

  it("keep the names of removed columns in the timeline and activity", async () => {
    const { t, project, doing, review, done } = await setup();
    const task = await createTask(t, project.key, { title: "Story", columnId: doing.id });
    const move = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: review.id },
      }),
    );
    expect(move.status).toBe(200);
    await removeColumnRow(review.id, done.id);
    for (const path of [
      `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`,
      `/api/workspaces/${t.workspaceId}/projects/${project.key}/activity`,
    ]) {
      const res = await call(req(path, { cookie: t.member.cookie }));
      expect(res.status).toBe(200);
      const page = await json<{ columns: Record<string, { name: string }> }>(res);
      expect(page.columns[review.id]).toEqual({ name: "Review" });
      expect(page.columns[doing.id]).toEqual({ name: "Doing" });
    }
  });

  it("don't count a move twice when the task's category changed after it was read", async () => {
    const { t, project, doing, done } = await setup();
    const parent = await createTask(t, project.key, { title: "Parent", columnId: doing.id });
    const child = await createTask(t, project.key, {
      title: "Child",
      columnId: doing.id,
      parent: parent.ref,
    });
    // A category re-map has already counted the child done, though its column hasn't changed.
    await env.DB.batch([
      env.DB.prepare("update task set status_category = 'done' where id = ?").bind(child.id),
      env.DB.prepare(
        "update task set descendant_done_count = descendant_done_count + 1 where id = ?",
      ).bind(parent.id),
    ]);
    const move = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${child.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: done.id },
      }),
    );
    expect(move.status).toBe(200);
    const row = await env.DB.prepare("select descendant_done_count as n from task where id = ?")
      .bind(parent.id)
      .first<{ n: number }>();
    expect(row?.n).toBe(1);
  });
});
