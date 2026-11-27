/** Feature 003 User Story 5: archive and restore (FR-005, FR-025–FR-027, FR-029). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, json, req } from "../support/fixtures";
import {
  type ApiTask,
  changeEvents,
  columnTasks,
  createProject,
  createTask,
  team,
} from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function setup() {
  const t = await team();
  const { project, columns } = await createProject(t);
  return {
    t,
    key: project.key,
    projectId: project.id,
    todo: columns[0]?.id as string,
    done: columns[2]?.id as string,
  };
}
type S = Awaited<ReturnType<typeof setup>>;
const post = (s: S, path: string, cookie = s.t.member.cookie) =>
  call(req(`/api/workspaces/${s.t.workspaceId}${path}`, { method: "POST", cookie, body: {} }));
const progressOf = async (s: S, ref: string) =>
  (
    await json<{ task: ApiTask }>(
      await call(
        req(`/api/workspaces/${s.t.workspaceId}/tasks/${ref}`, { cookie: s.t.member.cookie }),
      ),
    )
  ).task.progress;

describe("archiving tasks", () => {
  it("archives a task with its subtree, keeps numbers, and restores exactly that subtree", async () => {
    const s = await setup();
    const top = await createTask(s.t, s.key, { title: "Top" });
    const a = await createTask(s.t, s.key, { title: "A", parent: top.ref });
    const a1 = await createTask(s.t, s.key, { title: "A1", parent: a.ref, columnId: s.done });
    const a2 = await createTask(s.t, s.key, { title: "A2", parent: a.ref });
    // A2 archived on its own first: it stays archived when A comes back.
    expect(await json(await post(s, `/tasks/${a2.ref}/archive`))).toEqual({ archivedCount: 1 });
    expect(await progressOf(s, top.ref)).toEqual({ done: 1, total: 2 });

    expect(await json(await post(s, `/tasks/${a.ref}/archive`))).toEqual({ archivedCount: 2 });
    expect(await progressOf(s, top.ref)).toEqual({ done: 0, total: 0 });
    const rows = await getDb(env.DB)
      .k.selectFrom("task")
      .select(["number", "archive_root_id"])
      .where("id", "in", [a.id, a1.id, a2.id])
      .orderBy("number")
      .execute();
    expect(rows.map((r) => r.archive_root_id)).toEqual([a.id, a.id, a2.id]);
    expect((await changeEvents(a.id)).at(-1)?.action).toBe("task.archived");

    expect(await json(await post(s, `/tasks/${a.ref}/restore`))).toEqual({ restoredCount: 2 });
    expect(await progressOf(s, top.ref)).toEqual({ done: 1, total: 2 });
    expect((await changeEvents(a.id)).at(-1)?.action).toBe("task.restored");
    const after = await createTask(s.t, s.key, { title: "New" });
    expect(after.number).toBe(5);
  });

  it("won't restore a task on its own when it went with its parent, or sits under an archived one", async () => {
    const s = await setup();
    const top = await createTask(s.t, s.key, { title: "Top" });
    const child = await createTask(s.t, s.key, { title: "Child", parent: top.ref });
    await post(s, `/tasks/${top.ref}/archive`);
    const res = await post(s, `/tasks/${child.ref}/restore`);
    expect(res.status).toBe(409);
    const body = await json<{ code: string; message: string }>(res);
    expect(body.code).toBe("PARENT_ARCHIVED");
    expect(body.message).toBe(`Restore ${top.ref} first; this task was archived with it.`);
  });

  it("lists the archive's roots, newest first, with who archived them", async () => {
    const s = await setup();
    const one = await createTask(s.t, s.key, { title: "One" });
    const two = await createTask(s.t, s.key, { title: "Two" });
    await createTask(s.t, s.key, { title: "Two's child", parent: two.ref });
    await post(s, `/tasks/${one.ref}/archive`);
    await post(s, `/tasks/${two.ref}/archive`);
    const res = await call(
      req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/archive`, {
        cookie: s.t.viewer.cookie,
      }),
    );
    const page = await json<{
      items: { task: ApiTask; archivedByName: string; archivedSubtaskCount: number }[];
    }>(res);
    expect(page.items.map((i) => [i.task.title, i.archivedSubtaskCount, i.archivedByName])).toEqual(
      [
        ["Two", 1, s.t.member.name],
        ["One", 0, s.t.member.name],
      ],
    );
    expect((await columnTasks(s.t, s.key, s.todo)).map((x) => x.title)).toEqual([]);
  });
});

describe("archiving projects", () => {
  it("lets workspace admins archive and restore, makes tasks read-only, and hides it from the list", async () => {
    const s = await setup();
    const task = await createTask(s.t, s.key, { title: "Task" });
    expect((await post(s, `/projects/${s.key}/archive`)).status).toBe(403);
    const res = await post(s, `/projects/${s.key}/archive`, s.t.admin.cookie);
    expect(res.status).toBe(200);
    expect((await json<{ taskCount: number }>(res)).taskCount).toBe(1);

    const list = await json<{ key: string }[]>(
      await call(req(`/api/workspaces/${s.t.workspaceId}/projects`, { cookie: s.t.member.cookie })),
    );
    expect(list.map((p) => p.key)).not.toContain(s.key);
    const write = await post(s, `/tasks/${task.ref}/archive`);
    expect((await json(write)).code).toBe("PROJECT_ARCHIVED");

    expect((await post(s, `/projects/${s.key}/restore`, s.t.admin.cookie)).status).toBe(200);
    expect((await post(s, `/tasks/${task.ref}/archive`)).status).toBe(200);
  });

  it("stays within its query budgets (task archive 5, restore 5, project archive 4, archive list 3)", async () => {
    const s = await setup();
    const a = await createTask(s.t, s.key, { title: "A" });
    await createTask(s.t, s.key, { title: "A1", parent: a.ref });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(`/api/workspaces/${s.t.workspaceId}/projects`, { cookie: s.t.member.cookie }));
    await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/tasks/${a.ref}/archive`, {
          method: "POST",
          cookie: s.t.member.cookie,
          body: {},
        }),
      ),
    );
    await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/tasks/${a.ref}/restore`, {
          method: "POST",
          cookie: s.t.member.cookie,
          body: {},
        }),
      ),
    );
    await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/archive`, {
          cookie: s.t.member.cookie,
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/archive`, {
          method: "POST",
          cookie: s.t.admin.cookie,
          body: {},
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/restore`, {
          method: "POST",
          cookie: s.t.admin.cookie,
          body: {},
        }),
      ),
    );
  });
});
