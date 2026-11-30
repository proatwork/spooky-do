/**
 * Feature 004 research R3 (FR-013, FR-016): change records keep the "before" values the timeline's
 * sentences need, and a subtask archived or restored with its parent records it in its own history.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, req } from "../support/fixtures";
import { changeEvents, createProject, createTask, type Team, team } from "../support/projects";

const post = (t: Team, path: string, body: unknown = {}) =>
  call(
    req(`/api/workspaces/${t.workspaceId}${path}`, {
      method: "POST",
      cookie: t.member.cookie,
      body,
    }),
  );

const payloads = async (id: string) =>
  (await changeEvents(id)).map((e) => ({
    action: e.action,
    sequence: e.sequence,
    changes: JSON.parse(e.changes as string) as Record<string, unknown>,
  }));

describe("before values", () => {
  it("records the column a task left", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Move me" });
    const [todo, doing] = columns as unknown as [{ id: string }, { id: string }];
    expect((await post(t, `/tasks/${task.ref}/move`, { columnId: doing.id })).status).toBe(200);
    const moved = (await payloads(task.id)).at(-1);
    expect(moved).toMatchObject({
      action: "task.moved",
      changes: {
        columnId: doing.id,
        fromColumnId: todo.id,
        // Feature 011 research R7.
        category: "in_progress",
        fromCategory: "todo",
      },
    });
  });

  it("records the old title when the title changes, and only then", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Old title" });
    const patch = (body: unknown) =>
      call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, {
          method: "PATCH",
          cookie: t.member.cookie,
          body,
        }),
      );
    await patch({ title: "New title" });
    await patch({ priority: "high" });
    const [, renamed, prioritised] = await payloads(task.id);
    expect(renamed?.changes).toEqual({ title: "New title", fromTitle: "Old title" });
    expect(prioritised?.changes).toEqual({ priority: "high", fromPriority: "none" });
  });
});

describe("archiving and restoring a subtree", () => {
  it("records one event on each descendant, naming the task they went with", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const root = await createTask(t, project.key, { title: "Root" });
    const child = await createTask(t, project.key, { title: "Child", parent: root.ref });
    const grandchild = await createTask(t, project.key, { title: "Grand", parent: child.ref });
    const loner = await createTask(t, project.key, { title: "Archived alone", parent: root.ref });
    expect((await post(t, `/tasks/${loner.ref}/archive`)).status).toBe(200);
    expect((await post(t, `/tasks/${root.ref}/archive`)).status).toBe(200);

    expect((await payloads(root.id)).at(-1)).toMatchObject({
      action: "task.archived",
      changes: { subtreeCount: 2 },
    });
    for (const d of [child, grandchild]) {
      const events = await payloads(d.id);
      expect(events.map((e) => e.action)).toEqual(["task.created", "task.archived"]);
      expect(events[1]).toEqual({
        action: "task.archived",
        sequence: 2,
        changes: { archiveRootId: root.id },
      });
    }
    // Archived on its own earlier: not archived "with" the root.
    expect((await payloads(loner.id)).map((e) => e.action)).toEqual([
      "task.created",
      "task.archived",
    ]);
    expect((await payloads(loner.id)).at(-1)?.changes).toEqual({ subtreeCount: 0 });

    expect((await post(t, `/tasks/${root.ref}/restore`)).status).toBe(200);
    expect((await payloads(root.id)).at(-1)).toMatchObject({ action: "task.restored" });
    for (const d of [child, grandchild]) {
      expect((await payloads(d.id)).at(-1)).toEqual({
        action: "task.restored",
        sequence: 3,
        changes: { archiveRootId: root.id },
      });
    }
    expect((await payloads(loner.id)).at(-1)?.action).toBe("task.archived");

    const rows = await getDb(env.DB)
      .k.selectFrom("change_event")
      .select(["id", "actor_id", "via", "workspace_id", "project_id"])
      .where("subject_id", "in", [child.id, grandchild.id])
      .where("action", "in", ["task.archived", "task.restored"])
      .execute();
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r).toMatchObject({
        actor_id: t.member.id,
        via: "app",
        workspace_id: t.workspaceId,
        project_id: project.id,
      });
      expect(r.id).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it("records nothing on descendants when nothing was archived", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const root = await createTask(t, project.key, { title: "Root" });
    const child = await createTask(t, project.key, { title: "Child", parent: root.ref });
    await post(t, `/tasks/${root.ref}/archive`);
    // Archiving again, and restoring the subtask on its own, are refused or no-ops.
    await post(t, `/tasks/${root.ref}/archive`);
    expect((await post(t, `/tasks/${child.ref}/restore`)).status).toBe(409);
    expect((await payloads(child.id)).map((e) => e.action)).toEqual([
      "task.created",
      "task.archived",
    ]);
  });
});
