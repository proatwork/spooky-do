/** Feature 006 User Story 5: My tasks (FR-024–FR-027). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { moveTo, patchTask } from "../support/notifications";
import { createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Item {
  ref: string;
  priority: string;
  dueDate: string | null;
  ancestors: { ref: string }[];
  project: { key: string };
  column: { category: string };
}

const list = async (t: Team, who: TestUser) =>
  (
    await json<{ items: Item[] }>(
      await call(req(`/api/workspaces/${t.workspaceId}/my-tasks`, { cookie: who.cookie })),
    )
  ).items;

describe("my tasks", () => {
  it("lists open assigned tasks and subtasks, ordered by due date then priority", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const other = await createProject(t, t.member, { name: "Other" });
    const me = [t.viewer.id];
    const late = await createTask(t, project.key, {
      title: "Late",
      dueDate: "2020-01-01",
      assigneeIds: me,
    });
    const soonLow = await createTask(t, project.key, {
      title: "Soon low",
      dueDate: "2030-01-01",
      priority: "low",
      assigneeIds: me,
    });
    const soonUrgent = await createTask(t, project.key, {
      title: "Soon urgent",
      dueDate: "2030-01-01",
      priority: "urgent",
      assigneeIds: me,
    });
    const undated = await createTask(t, project.key, {
      title: "Undated",
      priority: "urgent",
      assigneeIds: me,
    });
    const sub = await createTask(t, project.key, {
      title: "Sub",
      parent: undated.ref,
      assigneeIds: me,
    });
    const elsewhere = await createTask(t, other.project.key, {
      title: "Elsewhere",
      assigneeIds: me,
    });
    // Not listed: done, cancelled, archived, archived project, someone else's.
    const done = await createTask(t, project.key, { title: "Done", assigneeIds: me });
    await moveTo(t, done.ref, columns.find((c) => c.category === "done")?.id as string);
    const archived = await createTask(t, project.key, { title: "Archived", assigneeIds: me });
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${archived.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    await createTask(t, project.key, { title: "Not mine", assigneeIds: [t.admin.id] });
    const gone = await createProject(t, t.member, { name: "Gone" });
    await createTask(t, gone.project.key, { title: "In archived project", assigneeIds: me });
    await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${gone.project.key}/archive`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );

    const items = await list(t, t.viewer);
    expect(items.map((i) => i.ref)).toEqual([
      late.ref,
      soonUrgent.ref,
      soonLow.ref,
      undated.ref,
      sub.ref,
      elsewhere.ref,
    ]);
    expect(items.find((i) => i.ref === sub.ref)?.ancestors.map((a) => a.ref)).toEqual([
      undated.ref,
    ]);
    expect(items.every((i) => !["done", "cancelled"].includes(i.column.category))).toBe(true);
  });

  it("orders undated tasks by priority, then project and number", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const me = [t.viewer.id];
    const a = await createTask(t, project.key, { title: "A", assigneeIds: me });
    const b = await createTask(t, project.key, { title: "B", priority: "high", assigneeIds: me });
    const c = await createTask(t, project.key, { title: "C", assigneeIds: me });
    expect((await list(t, t.viewer)).map((i) => i.ref)).toEqual([b.ref, a.ref, c.ref]);
    await patchTask(t, c.ref, { dueDate: "2031-05-05" });
    expect((await list(t, t.viewer)).map((i) => i.ref)).toEqual([c.ref, b.ref, a.ref]);
  });

  it("is scoped to the workspace and the caller, and allowed for Viewers", async () => {
    const t = await team();
    const { project } = await createProject(t);
    await createTask(t, project.key, { title: "Mine", assigneeIds: [t.viewer.id] });
    expect(await list(t, t.admin)).toEqual([]);
    const other = await team();
    expect(
      (
        await call(
          req(`/api/workspaces/${t.workspaceId}/my-tasks`, { cookie: other.member.cookie }),
        )
      ).status,
    ).toBe(404);
  });

  it("stays within budget 4", async () => {
    const t = await team();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.viewer.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(req(`/api/workspaces/${t.workspaceId}/my-tasks`, { cookie: t.viewer.cookie })),
    );
    expect(res.status).toBe(200);
  });
});
