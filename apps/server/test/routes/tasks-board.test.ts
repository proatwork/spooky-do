/** Feature 003 User Story 1: creating and moving tasks on the board (FR-007, FR-011, FR-023). */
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
    await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${key}/columns/${todo}/tasks`, {
          cookie: t.member.cookie,
        }),
      ),
    );
  });
});
