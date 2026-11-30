/** Feature 003 User Story 1: creating and moving tasks on the board (FR-007, FR-011, FR-023). */
import { env } from "cloudflare:workers";
import { MAX_TASK_DESCRIPTION_LENGTH } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, createUser, json, req } from "../support/fixtures";
import {
  type ApiTask,
  changeEvents,
  columnTasks,
  createProject,
  createTask,
  setShowSubtasksOnBoard,
  team,
} from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function board() {
  const t = await team();
  const { project, columns } = await createProject(t);
  const [todo, doing, done] = columns.map((c) => c.id) as [string, string, string];
  return { t, key: project.key, projectId: project.id, todo, doing, done };
}

const move = (
  t: Awaited<ReturnType<typeof team>>,
  ref: string,
  body: Record<string, unknown>,
  cookie = t.member.cookie,
) =>
  call(req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/move`, { method: "POST", cookie, body }));

describe("creating tasks", () => {
  it("numbers tasks from the project key, appends to the first column and records the change", async () => {
    const { t, key, todo } = await board();
    const a = await createTask(t, key, { title: " Prepare laptop " });
    const b = await createTask(t, key, { title: "Write welcome email" });
    expect([a.ref, b.ref]).toEqual([`${key}-1`, `${key}-2`]);
    expect(a).toMatchObject({ title: "Prepare laptop", columnId: todo, statusCategory: "todo" });
    expect(a.rank < b.rank).toBe(true);
    expect((await columnTasks(t, key, todo)).map((x) => x.ref)).toEqual([a.ref, b.ref]);
    expect(await changeEvents(a.id)).toMatchObject([{ action: "task.created", sequence: 1 }]);
  });

  it("gives 20 concurrent creations 20 distinct, consecutive numbers", async () => {
    const { t, key } = await board();
    const created = await Promise.all(
      Array.from({ length: 20 }, (_, i) => createTask(t, key, { title: `Task ${i}` })),
    );
    expect(created.map((x) => x.number).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });

  it("never reuses a number, even after archiving", async () => {
    const { t, key } = await board();
    const a = await createTask(t, key, { title: "One" });
    await getDb(env.DB)
      .k.updateTable("task")
      .set({ archived_at: 1, archived_by: t.member.id, archive_root_id: a.id })
      .where("id", "=", a.id)
      .execute();
    const b = await createTask(t, key, { title: "Two" });
    expect(b.number).toBe(2);
  });

  it("creates between given neighbours", async () => {
    const { t, key, todo } = await board();
    const a = await createTask(t, key, { title: "A" });
    const c = await createTask(t, key, { title: "C" });
    const b = await createTask(t, key, { title: "B", before: a.ref, after: c.ref });
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual(["A", "B", "C"]);
    expect(b.columnId).toBe(todo);
  });

  it("refuses a column outside the project's template", async () => {
    const { t, key } = await board();
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { title: "X", columnId: "wfc_nope" },
      }),
    );
    expect(res.status).toBe(422);
  });
});

const postTask = (
  t: Awaited<ReturnType<typeof team>>,
  key: string,
  body: Record<string, unknown>,
  cookie = t.member.cookie,
) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, { method: "POST", cookie, body }),
  );

/** What a project has written, to show a refused create wrote nothing. */
async function written(projectId: string) {
  const db = getDb(env.DB).k;
  const [tasks, events, project] = await Promise.all([
    db
      .selectFrom("task")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("project_id", "=", projectId)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("change_event")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("project_id", "=", projectId)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("project")
      .select("next_task_number")
      .where("id", "=", projectId)
      .executeTakeFirstOrThrow(),
  ]);
  return { tasks: Number(tasks.n), events: Number(events.n), next: project.next_task_number };
}

describe("creating tasks with properties", () => {
  it("applies the description, priority, due date and assignees in the same write", async () => {
    const { t, key, todo } = await board();
    const res = await postTask(t, key, {
      title: "Order a laptop",
      description: "**Before** day one",
      priority: "high",
      dueDate: "2026-12-01",
      assigneeIds: [t.member.id, t.admin.id, t.member.id],
    });
    expect(res.status).toBe(201);
    const task = (await json<{ task: ApiTask }>(res)).task;
    expect(task).toMatchObject({
      title: "Order a laptop",
      columnId: todo,
      priority: "high",
      dueDate: "2026-12-01",
    });
    expect(task.assignees.map((a) => a.userId).sort()).toEqual([t.member.id, t.admin.id].sort());

    const detail = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, { cookie: t.viewer.cookie }),
    );
    const stored = (await json<{ task: ApiTask }>(detail)).task;
    expect(stored).toMatchObject({
      description: "**Before** day one",
      priority: "high",
      dueDate: "2026-12-01",
    });
    expect(stored.assignees.map((a) => a.userId).sort()).toEqual([t.member.id, t.admin.id].sort());

    // One record for the whole creation, without the description's text.
    const events = await changeEvents(task.id);
    expect(events.map((e) => e.action)).toEqual(["task.created"]);
    expect(JSON.parse(events[0]?.changes as string)).toEqual({
      title: "Order a laptop",
      columnId: todo,
      parentId: null,
      depth: 1,
      rank: task.rank,
      priority: "high",
      dueDate: "2026-12-01",
      assigneeIds: [t.member.id, t.admin.id],
      descriptionSet: true,
    });
  });

  it("records only the properties given", async () => {
    const { t, key, todo } = await board();
    const plain = await createTask(t, key, { title: "Plain" });
    const empty = await createTask(t, key, {
      title: "Empty",
      description: "",
      dueDate: null,
      assigneeIds: [],
    });
    expect(empty).toMatchObject({ priority: "none", dueDate: null, assignees: [] });
    for (const task of [plain, empty]) {
      const [created] = await changeEvents(task.id);
      expect(JSON.parse(created?.changes as string)).toEqual({
        title: task.title,
        columnId: todo,
        parentId: null,
        depth: 1,
        rank: task.rank,
      });
    }
    const urgent = await createTask(t, key, { title: "Urgent", priority: "urgent" });
    const [created] = await changeEvents(urgent.id);
    expect(JSON.parse(created?.changes as string)).toEqual({
      title: "Urgent",
      columnId: todo,
      parentId: null,
      depth: 1,
      rank: urgent.rank,
      priority: "urgent",
    });
  });

  it("refuses assignees outside the workspace with NOT_A_MEMBER, writing nothing", async () => {
    const { t, key, projectId } = await board();
    await createTask(t, key, { title: "Existing" });
    const before = await written(projectId);
    const res = await postTask(t, key, {
      title: "Hire",
      assigneeIds: [t.member.id, t.outsider.id],
      priority: "low",
    });
    expect(res.status).toBe(422);
    const body = await json<{ code: string; details: { userIds: string[] } }>(res);
    expect(body.code).toBe("NOT_A_MEMBER");
    expect(body.details.userIds).toEqual([t.outsider.id]);
    expect(await written(projectId)).toEqual(before);
  });

  it("counts distinct people toward the 50-assignee limit", async () => {
    const { t, key } = await board();
    const ids = [t.member.id, t.admin.id];
    const res = await postTask(t, key, {
      title: "Repeated",
      assigneeIds: Array.from({ length: 51 }, (_, i) => ids[i % 2] as string),
    });
    expect(res.status).toBe(201);
    const task = (await json<{ task: ApiTask }>(res)).task;
    expect(task.assignees.map((a) => a.userId).sort()).toEqual([...ids].sort());
  });

  it("accepts a deployment admin who isn't in the workspace as an assignee", async () => {
    const { t, key } = await board();
    const admin = await createUser({ role: "deployment_admin" });
    const res = await postTask(t, key, { title: "Audit", assigneeIds: [admin.id] });
    expect(res.status).toBe(201);
    const task = (await json<{ task: ApiTask }>(res)).task;
    expect(task.assignees.map((a) => a.userId)).toEqual([admin.id]);
  });

  it.each([
    ["over 50 assignees", { assigneeIds: Array.from({ length: 51 }, (_, i) => `usr_${i}`) }],
    ["a date that doesn't exist", { dueDate: "2026-02-30" }],
    ["a date in another format", { dueDate: "01/12/2026" }],
    ["a description too long", { description: "x".repeat(MAX_TASK_DESCRIPTION_LENGTH + 1) }],
    ["an unknown priority", { priority: "critical" }],
    ["an unknown position", { position: "middle" }],
  ])("refuses %s with VALIDATION_FAILED", async (_, extra) => {
    const { t, key, projectId } = await board();
    const before = await written(projectId);
    const res = await postTask(t, key, { title: "X", ...extra });
    expect(res.status).toBe(422);
    expect((await json(res)).code).toBe("VALIDATION_FAILED");
    expect(await written(projectId)).toEqual(before);
  });

  it("takes a description of exactly the limit", async () => {
    const { t, key } = await board();
    const res = await postTask(t, key, {
      title: "Long",
      description: "x".repeat(MAX_TASK_DESCRIPTION_LENGTH),
    });
    expect(res.status).toBe(201);
  });

  it('puts a task with position "top" first; before/after still win; no position stays last', async () => {
    const { t, key, todo, doing } = await board();
    const a = await createTask(t, key, { title: "A" });
    const b = await createTask(t, key, { title: "B" });
    await createTask(t, key, { title: "C", position: "top" });
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual(["C", "A", "B"]);
    await createTask(t, key, { title: "D", position: "top", before: a.ref, after: b.ref });
    await createTask(t, key, { title: "E" });
    await createTask(t, key, { title: "F", position: "bottom" });
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual([
      "C",
      "A",
      "D",
      "B",
      "E",
      "F",
    ]);
    // An empty column, and a subtask on a board that shows them.
    await createTask(t, key, { title: "First", columnId: doing, position: "top" });
    await createTask(t, key, { title: "Sub", columnId: doing, parent: a.ref, position: "top" });
    expect((await columnTasks(t, key, doing)).map((x) => x.title)).toEqual(["Sub", "First"]);
  });

  it("ranks before the first live task, past archived ones", async () => {
    const { t, key, todo } = await board();
    const a = await createTask(t, key, { title: "A" });
    await createTask(t, key, { title: "B" });
    const archived = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${a.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archived.status).toBe(200);
    await createTask(t, key, { title: "Top", position: "top" });
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual(["Top", "B"]);
  });

  it("ranks a task in a column whose tasks are all archived", async () => {
    const { t, key, todo } = await board();
    const a = await createTask(t, key, { title: "A" });
    const archived = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${a.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archived.status).toBe(200);
    const top = await createTask(t, key, { title: "Top", position: "top" });
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual(["Top"]);
    expect(top.rank).not.toBe("");
  });

  it("refuses Viewers and archived projects", async () => {
    const { t, key, projectId } = await board();
    const body = { title: "X", priority: "high", assigneeIds: [t.member.id], position: "top" };
    const viewer = await postTask(t, key, body, t.viewer.cookie);
    expect(viewer.status).toBe(403);
    expect((await json(viewer)).code).toBe("FORBIDDEN");
    await getDb(env.DB)
      .k.updateTable("project")
      .set({ archived_at: Date.now(), archived_by: t.admin.id })
      .where("id", "=", projectId)
      .execute();
    const before = await written(projectId);
    const archived = await postTask(t, key, body);
    expect(archived.status).toBe(409);
    expect((await json(archived)).code).toBe("PROJECT_ARCHIVED");
    expect(await written(projectId)).toEqual(before);
  });

  it("stays within its query budget with every property set (4)", async () => {
    const { t, key, doing } = await board();
    await createTask(t, key, { title: "A", columnId: doing });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(`/api/workspaces/${t.workspaceId}/projects`, { cookie: t.member.cookie }));
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, {
          method: "POST",
          cookie: t.member.cookie,
          body: {
            title: "Budget",
            columnId: doing,
            description: "Notes",
            priority: "medium",
            dueDate: "2026-12-24",
            assigneeIds: [t.member.id, t.admin.id],
            position: "top",
          },
        }),
      ),
    );
  });
});

describe("moving tasks", () => {
  it("moves between and within columns, writing only the moved row, and keeps the order", async () => {
    const { t, key, todo, doing } = await board();
    const a = await createTask(t, key, { title: "A" });
    const b = await createTask(t, key, { title: "B" });
    const c = await createTask(t, key, { title: "C" });
    const before = await getDb(env.DB)
      .k.selectFrom("task")
      .select(["id", "updated_at", "rank"])
      .where("id", "in", [a.id, b.id])
      .execute();

    // C to the top of To Do.
    const top = await move(t, c.ref, { columnId: todo, after: a.ref });
    expect(top.status).toBe(200);
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual(["C", "A", "B"]);
    const untouched = await getDb(env.DB)
      .k.selectFrom("task")
      .select(["id", "updated_at", "rank"])
      .where("id", "in", [a.id, b.id])
      .execute();
    expect(untouched).toEqual(before);

    // A to In Progress.
    const res = await move(t, a.ref, { columnId: doing });
    const moved = (await json<{ task: ApiTask }>(res)).task;
    expect(moved).toMatchObject({ columnId: doing, statusCategory: "in_progress" });
    expect((await columnTasks(t, key, todo)).map((x) => x.title)).toEqual(["C", "B"]);
    expect((await changeEvents(a.id)).map((e) => e.action)).toEqual(["task.created", "task.moved"]);
  });

  it("orders tasks that share a rank by id, and renumbers the column to place a task between them", async () => {
    const { t, key, todo } = await board();
    const a = await createTask(t, key, { title: "A" });
    const b = await createTask(t, key, { title: "B" });
    const c = await createTask(t, key, { title: "C" });
    // Simulate two concurrent drops into the same gap.
    await getDb(env.DB)
      .k.updateTable("task")
      .set({ rank: a.rank })
      .where("id", "=", b.id)
      .execute();
    const order = (await columnTasks(t, key, todo)).map((x) => x.id);
    expect(order.slice(0, 2).sort()).toEqual([a.id, b.id].sort());

    const [first, second] = order as [string, string];
    const refOf = (id: string) => [a, b, c].find((x) => x.id === id)?.ref as string;
    const res = await move(t, c.ref, {
      columnId: todo,
      before: refOf(first),
      after: refOf(second),
    });
    expect(res.status).toBe(200);
    expect((await columnTasks(t, key, todo)).map((x) => x.id)).toEqual([first, c.id, second]);
  });

  it("moves to the end of the column when no neighbours are given", async () => {
    const { t, key, todo, doing } = await board();
    const a = await createTask(t, key, { title: "A" });
    const b = await createTask(t, key, { title: "B", columnId: doing });
    const c = await createTask(t, key, { title: "C", columnId: doing });
    await move(t, a.ref, { columnId: doing });
    expect((await columnTasks(t, key, doing)).map((x) => x.title)).toEqual(["B", "C", "A"]);
    expect(await columnTasks(t, key, todo)).toEqual([]);
    void b;
    void c;
  });

  it("refuses Viewers and writes to an archived project", async () => {
    const { t, key, doing, projectId } = await board();
    const a = await createTask(t, key, { title: "A" });
    expect((await move(t, a.ref, { columnId: doing }, t.viewer.cookie)).status).toBe(403);
    await getDb(env.DB)
      .k.updateTable("project")
      .set({ archived_at: Date.now(), archived_by: t.admin.id })
      .where("id", "=", projectId)
      .execute();
    const res = await move(t, a.ref, { columnId: doing });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("PROJECT_ARCHIVED");
  });
});

describe("column pages", () => {
  it("pages 50 at a time with a cursor, without gaps or repeats", async () => {
    const { t, key, todo } = await board();
    for (let i = 0; i < 53; i++) await createTask(t, key, { title: `T${i}` });
    const first = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}/columns/${todo}/tasks`, {
        cookie: t.viewer.cookie,
      }),
    );
    const page = await json<{ items: ApiTask[]; nextCursor: string | null }>(first);
    expect(page.items).toHaveLength(50);
    expect(page.nextCursor).not.toBeNull();
    const all = await columnTasks(t, key, todo);
    expect(all.map((x) => x.title)).toEqual(Array.from({ length: 53 }, (_, i) => `T${i}`));
  });

  it("gives a first page the column's total, as the board shows it; later pages leave it out", async () => {
    const { t, key, todo, doing } = await board();
    const tasks: ApiTask[] = [];
    for (let i = 0; i < 52; i++) tasks.push(await createTask(t, key, { title: `T${i}` }));
    const top = tasks[0] as ApiTask;
    await createTask(t, key, { title: "Sub", parent: top.ref });
    await createTask(t, key, { title: "Elsewhere", columnId: doing });
    const archived = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${(tasks[1] as ApiTask).ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archived.status).toBe(200);
    type ColumnPage = { items: ApiTask[]; nextCursor: string | null; total?: number };
    const page = async (cursor?: string) =>
      json<ColumnPage>(
        await call(
          req(
            `/api/workspaces/${t.workspaceId}/projects/${key}/columns/${todo}/tasks${
              cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""
            }`,
            { cookie: t.viewer.cookie },
          ),
        ),
      );

    // 52 top-level tasks, one archived, plus a subtask: new projects show subtasks.
    const first = await page();
    expect(first.items).toHaveLength(50);
    expect(first.total).toBe(52);
    const second = await page(first.nextCursor as string);
    expect(second.items).toHaveLength(2);
    expect(second).not.toHaveProperty("total");

    await setShowSubtasksOnBoard(t, key, false);
    expect((await page()).total).toBe(51);
  });

  it("answers not-found for a column outside the project, or another workspace", async () => {
    const { t, key } = await board();
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}/columns/wfc_nope/tasks`, {
        cookie: t.member.cookie,
      }),
    );
    expect(res.status).toBe(404);
    const other = await team();
    const res2 = await call(
      req(`/api/workspaces/${other.workspaceId}/projects/${key}/columns/wfc_todo/tasks`, {
        cookie: other.member.cookie,
      }),
    );
    expect(res2.status).toBe(404);
  });

  it("stays within its query budgets (create 4, move 4, column page 3)", async () => {
    const { t, key, todo, doing } = await board();
    const a = await createTask(t, key, { title: "A" });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(`/api/workspaces/${t.workspaceId}/projects`, { cookie: t.member.cookie }));
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { title: "Budget" },
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${a.ref}/move`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { columnId: doing },
        }),
      ),
    );
    // The first page counts the column's total in the same batch.
    await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${key}/columns/${todo}/tasks`, {
          cookie: t.member.cookie,
        }),
      ),
    );
  });
});
