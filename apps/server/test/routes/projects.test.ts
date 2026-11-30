/** Feature 003 User Story 1 and FR-001–FR-006: projects (contracts/http-api.md "Projects"). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, json, req } from "../support/fixtures";
import {
  type ApiProject,
  changeEvents,
  createProject,
  createTask,
  nextKey,
  setShowSubtasksOnBoard,
  team,
} from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const post = (workspaceId: string, cookie: string, body: unknown) =>
  call(req(`/api/workspaces/${workspaceId}/projects`, { method: "POST", cookie, body }));

describe("creating projects", () => {
  it("creates a project on the starter template's columns, recording the change", async () => {
    const t = await team();
    const key = nextKey();
    const { project, columns } = await createProject(t, t.member, {
      name: "  Onboarding ",
      key,
      description: "New hires",
    });
    expect(project).toMatchObject({ key, name: "Onboarding", description: "New hires" });
    expect(project).not.toHaveProperty("nextTaskNumber");
    expect(columns.map((c) => [c.name, c.category])).toEqual([
      ["To Do", "todo"],
      ["In Progress", "in_progress"],
      ["Done", "done"],
    ]);
    const events = await changeEvents(project.id);
    expect(events).toMatchObject([
      { action: "project.created", sequence: 1, actor_id: t.member.id, via: "app" },
    ]);
  });

  it("shows subtasks on the board in new projects, recorded in the change (feature 005)", async () => {
    const t = await team();
    const key = nextKey();
    const { project } = await createProject(t, t.member, { name: "Hiring", key });
    expect(project.showSubtasksOnBoard).toBe(true);
    const row = await getDb(env.DB)
      .k.selectFrom("project")
      .select("show_subtasks_on_board")
      .where("id", "=", project.id)
      .executeTakeFirstOrThrow();
    expect(row.show_subtasks_on_board).toBe(1);
    const [created] = await changeEvents(project.id);
    expect(JSON.parse(created?.changes as string)).toEqual({
      key,
      name: "Hiring",
      description: null,
      showSubtasksOnBoard: true,
      // Feature 009 FR-019: the template it was created from.
      templateId: "wft_starter",
    });

    await setShowSubtasksOnBoard(t, key, false);
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}`, { cookie: t.member.cookie }),
    );
    expect((await json<{ project: ApiProject }>(res)).project.showSubtasksOnBoard).toBe(false);
  });

  it("leaves an existing project's board setting as it is", async () => {
    const t = await team();
    const { project: older } = await createProject(t);
    // A project from before feature 005, created with the old default.
    await getDb(env.DB)
      .k.updateTable("project")
      .set({ show_subtasks_on_board: 0 })
      .where("id", "=", older.id)
      .execute();
    await createProject(t);
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${older.key}`, { cookie: t.member.cookie }),
    );
    expect((await json<{ project: ApiProject }>(res)).project.showSubtasksOnBoard).toBe(false);
  });

  it.each(["o", "1AB", "TOOLONG1", "on-b"])("refuses the key %j", async (key) => {
    const t = await team();
    const res = await post(t.workspaceId, t.member.cookie, { name: "X", key });
    expect(res.status).toBe(422);
    expect((await json(res)).code).toBe("VALIDATION_FAILED");
  });

  it("refuses a key already used in the workspace, naming the project, archived ones too", async () => {
    const t = await team();
    const { project } = await createProject(t, t.member, { name: "Hiring" });
    const res = await post(t.workspaceId, t.member.cookie, { name: "Other", key: project.key });
    expect(res.status).toBe(409);
    const body = await json<{ code: string; message: string; details: object }>(res);
    expect(body.code).toBe("PROJECT_KEY_TAKEN");
    expect(body.message).toBe(`${project.key} is already used by Hiring in this workspace.`);

    await getDb(env.DB)
      .k.updateTable("project")
      .set({ archived_at: Date.now(), archived_by: t.admin.id })
      .where("id", "=", project.id)
      .execute();
    const again = await post(t.workspaceId, t.member.cookie, { name: "Other", key: project.key });
    expect((await json(again)).code).toBe("PROJECT_KEY_TAKEN");
  });

  it("lets the same key exist in another workspace", async () => {
    const a = await team();
    const b = await team();
    const { project } = await createProject(a);
    const res = await post(b.workspaceId, b.member.cookie, { name: "X", key: project.key });
    expect(res.status).toBe(201);
  });

  it("refuses Viewers, and answers not-found to outsiders", async () => {
    const t = await team();
    const viewer = await post(t.workspaceId, t.viewer.cookie, { name: "X", key: nextKey() });
    expect(viewer.status).toBe(403);
    const outsider = await post(t.workspaceId, t.outsider.cookie, { name: "X", key: nextKey() });
    expect(outsider.status).toBe(404);
  });
});

describe("reading projects", () => {
  it("lists active projects by name with open-task counts", async () => {
    const t = await team();
    const { project: b, columns } = await createProject(t, t.member, { name: "Beta" });
    await createProject(t, t.member, { name: "Alpha" });
    await createTask(t, b.key, { title: "One" });
    await createTask(t, b.key, { title: "Two" });
    await createTask(t, b.key, { title: "Done already", columnId: columns[2]?.id });

    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects`, { cookie: t.viewer.cookie }),
    );
    const list = await json<{ name: string; openTaskCount: number }[]>(res);
    expect(list.map((p) => [p.name, p.openTaskCount])).toEqual([
      ["Alpha", 0],
      ["Beta", 2],
    ]);
  });

  it("gets a project with its columns, by key in any case", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key.toLowerCase()}`, {
        cookie: t.viewer.cookie,
      }),
    );
    expect(res.status).toBe(200);
    const body = await json<{ project: { id: string }; columns: unknown[] }>(res);
    expect(body.project.id).toBe(project.id);
    expect(body.columns).toHaveLength(3);
  });

  it("answers not-found for another workspace's project", async () => {
    const a = await team();
    const b = await team();
    const { project } = await createProject(a);
    const res = await call(
      req(`/api/workspaces/${b.workspaceId}/projects/${project.key}`, { cookie: b.admin.cookie }),
    );
    expect(res.status).toBe(404);
  });

  it("stays within its query budgets (list 3, create 4, get 3)", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(`/api/workspaces/${t.workspaceId}/projects`, { cookie: t.member.cookie }));
    await expectBudget(counter, 3, () =>
      run(req(`/api/workspaces/${t.workspaceId}/projects`, { cookie: t.member.cookie })),
    );
    // 4 from feature 009: the template is resolved before the insert (FR-019).
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { name: "Budget", key: nextKey() },
        }),
      ),
    );
    await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${project.key}`, {
          cookie: t.member.cookie,
        }),
      ),
    );
  });
});
