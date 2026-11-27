/** Feature 003 User Story 3 and constitution XII: subtasks (FR-013–FR-021). */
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
  const [todo, , done] = columns.map((c) => c.id) as [string, string, string];
  return { t, key: project.key, projectId: project.id, todo, done };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const sub = (s: Setup, parent: ApiTask, title: string, extra: Record<string, unknown> = {}) =>
  createTask(s.t, s.key, { title, parent: parent.ref, ...extra });

const reparent = (s: Setup, task: ApiTask, parent: ApiTask | null) =>
  call(
    req(`/api/workspaces/${s.t.workspaceId}/tasks/${task.ref}/reparent`, {
      method: "POST",
      cookie: s.t.member.cookie,
      body: { parent: parent?.ref ?? null },
    }),
  );

async function get(s: Setup, ref: string): Promise<ApiTask> {
  const res = await call(
    req(`/api/workspaces/${s.t.workspaceId}/tasks/${ref}`, { cookie: s.t.member.cookie }),
  );
  return (await json<{ task: ApiTask }>(res)).task;
}

async function chain(s: Setup, length: number): Promise<ApiTask[]> {
  const tasks = [await createTask(s.t, s.key, { title: "Level 1" })];
  for (let i = 2; i <= length; i++) tasks.push(await sub(s, tasks.at(-1) as ApiTask, `Level ${i}`));
  return tasks;
}

/** Recomputes every task's counters from the rows and compares with the stored ones. */
async function expectCountersTrue(projectId: string) {
  const rows = await getDb(env.DB)
    .k.selectFrom("task")
    .select([
      "id",
      "parent_id",
      "status_category",
      "archived_at",
      "descendant_count",
      "descendant_done_count",
    ])
    .where("project_id", "=", projectId)
    .execute();
  const live = rows.filter((r) => r.archived_at === null);
  const childrenOf = (id: string) => live.filter((r) => r.parent_id === id);
  const tally = (id: string): [number, number] =>
    childrenOf(id).reduce<[number, number]>(
      ([n, d], c) => {
        const [cn, cd] = tally(c.id);
        const done = c.status_category === "done" || c.status_category === "cancelled" ? 1 : 0;
        return [n + 1 + cn, d + done + cd];
      },
      [0, 0],
    );
  for (const r of live) {
    expect([r.descendant_count, r.descendant_done_count], r.id).toEqual(tally(r.id));
  }
}

describe("creating subtasks", () => {
  it("makes full tasks in the same project, with ancestors and progress", async () => {
    const s = await setup();
    const [top, mid, leaf] = await chain(s, 3);
    expect(leaf).toMatchObject({ depth: 3, parentId: mid?.id });
    const read = await get(s, (leaf as ApiTask).ref);
    expect(read.ancestors.map((a) => a.ref)).toEqual([top?.ref, mid?.ref]);
    expect((await get(s, (top as ApiTask).ref)).progress).toEqual({ done: 0, total: 2 });
  });

  it("refuses a sixth level, naming the task at the limit", async () => {
    const s = await setup();
    const five = await chain(s, 5);
    const res = await call(
      req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/tasks`, {
        method: "POST",
        cookie: s.t.member.cookie,
        body: { title: "Too deep", parent: five[4]?.ref },
      }),
    );
    expect(res.status).toBe(422);
    const body = await json<{ code: string; message: string }>(res);
    expect(body.code).toBe("HIERARCHY_TOO_DEEP");
    expect(body.message).toBe(
      `Subtasks can go 5 levels deep. ${five[4]?.ref} is already at level 5.`,
    );
  });

  it("counts done and cancelled descendants as done, at every level", async () => {
    const s = await setup();
    const [top, mid] = await chain(s, 2);
    await sub(s, mid as ApiTask, "Finished", { columnId: s.done });
    expect((await get(s, (top as ApiTask).ref)).progress).toEqual({ done: 1, total: 2 });
    const move = await call(
      req(`/api/workspaces/${s.t.workspaceId}/tasks/${mid?.ref}/move`, {
        method: "POST",
        cookie: s.t.member.cookie,
        body: { columnId: s.done },
      }),
    );
    expect(move.status).toBe(200);
    expect((await get(s, (top as ApiTask).ref)).progress).toEqual({ done: 2, total: 2 });
    await expectCountersTrue(s.projectId);
  });
});

describe("moving to another parent", () => {
  it("moves the whole subtree, updating depths and both chains' progress", async () => {
    const s = await setup();
    const a = await createTask(s.t, s.key, { title: "A" });
    const b = await createTask(s.t, s.key, { title: "B" });
    const child = await sub(s, a, "Child");
    const grandchild = await sub(s, child, "Grandchild", { columnId: s.done });

    const res = await reparent(s, child, b);
    expect(res.status).toBe(200);
    const moved = (await json<{ task: ApiTask }>(res)).task;
    expect(moved).toMatchObject({ parentId: b.id, depth: 2 });
    expect(moved.ancestors.map((x) => x.ref)).toEqual([b.ref]);
    expect((await get(s, grandchild.ref)).ancestors.map((x) => x.ref)).toEqual([b.ref, child.ref]);
    expect((await get(s, a.ref)).progress).toEqual({ done: 0, total: 0 });
    expect((await get(s, b.ref)).progress).toEqual({ done: 1, total: 2 });
    expect((await changeEvents(child.id)).at(-1)?.action).toBe("task.reparented");
    await expectCountersTrue(s.projectId);

    const top = await reparent(s, child, null);
    expect((await json<{ task: ApiTask }>(top)).task).toMatchObject({ parentId: null, depth: 1 });
    expect((await get(s, grandchild.ref)).depth).toBe(2);
    await expectCountersTrue(s.projectId);
  });

  it("refuses moving a task under itself or one of its descendants", async () => {
    const s = await setup();
    const [top, , leaf] = await chain(s, 3);
    for (const target of [top, leaf]) {
      const res = await reparent(s, top as ApiTask, target as ApiTask);
      expect(res.status).toBe(422);
      const body = await json<{ code: string; message: string }>(res);
      expect(body.code).toBe("HIERARCHY_CYCLE");
      expect(body.message).toBe("A task can't go under one of its own subtasks.");
    }
  });

  it("refuses a move that would take the subtree past 5 levels", async () => {
    const s = await setup();
    const deep = await chain(s, 4);
    const [p, c] = await chain(s, 2);
    const res = await reparent(s, p as ApiTask, deep[3] as ApiTask);
    expect((await json(res)).code).toBe("HIERARCHY_TOO_DEEP");
    // Without its child it fits exactly.
    expect((await reparent(s, c as ApiTask, deep[3] as ApiTask)).status).toBe(200);
  });

  it("keeps the tree valid when two conflicting moves run at the same time", async () => {
    const s = await setup();
    const a = await createTask(s.t, s.key, { title: "A" });
    const b = await createTask(s.t, s.key, { title: "B" });
    const [ra, rb] = await Promise.all([reparent(s, a, b), reparent(s, b, a)]);
    const statuses = [ra.status, rb.status].sort();
    expect(statuses).toEqual([200, 422]);
    const rows = await getDb(env.DB)
      .k.selectFrom("task")
      .select(["id", "parent_id", "depth"])
      .where("id", "in", [a.id, b.id])
      .execute();
    const roots = rows.filter((r) => r.parent_id === null);
    expect(roots).toHaveLength(1);
    expect(rows.find((r) => r.parent_id !== null)?.depth).toBe(2);
    await expectCountersTrue(s.projectId);
  });

  it("counts archived descendants toward the depth limit, since they move with the subtree", async () => {
    const s = await setup();
    const deep = await chain(s, 3);
    const [p, c] = await chain(s, 2);
    await call(
      req(`/api/workspaces/${s.t.workspaceId}/tasks/${(c as ApiTask).ref}/archive`, {
        method: "POST",
        cookie: s.t.member.cookie,
        body: {},
      }),
    );
    // P alone would fit under level 3; with its archived child it would reach level 5... and 6.
    const res = await reparent(s, p as ApiTask, deep[2] as ApiTask);
    expect(res.status).toBe(200);
    const deeper = await chain(s, 4);
    const again = await reparent(s, p as ApiTask, deeper[3] as ApiTask);
    expect((await json(again)).code).toBe("HIERARCHY_TOO_DEEP");
    await expectCountersTrue(s.projectId);
  });

  it("keeps progress true when another change lands between a write's read and its batch", async () => {
    const s = await setup();
    const parent = await createTask(s.t, s.key, { title: "Parent" });
    const other = await createTask(s.t, s.key, { title: "Other parent" });
    const ws = `/api/workspaces/${s.t.workspaceId}`;
    const api = (path: string, body: unknown, d1?: D1Database) => {
      const request = req(`${ws}${path}`, { method: "POST", cookie: s.t.member.cookie, body });
      return d1 ? callWith(request, { DB: d1 }) : call(request);
    };
    const [, inProgress] = (await getDb(env.DB)
      .k.selectFrom("workflow_column")
      .select("id")
      .orderBy("position")
      .execute()) as [{ id: string }, { id: string }];

    // A move worked out from To Do, while another request finished the task first.
    const a = await sub(s, parent, "A");
    const moveRes = await api(
      `/tasks/${a.ref}/move`,
      { columnId: inProgress.id },
      racingD1(env.DB, "update task set column_id", () =>
        api(`/tasks/${a.ref}/move`, { columnId: s.done }),
      ),
    );
    expect(moveRes.status).toBe(200);
    await expectCountersTrue(s.projectId);

    // A move worked out under one parent, while another request moved the task elsewhere.
    const b = await sub(s, parent, "B");
    const moveRes2 = await api(
      `/tasks/${b.ref}/move`,
      { columnId: s.done },
      racingD1(env.DB, "update task set column_id", () =>
        api(`/tasks/${b.ref}/reparent`, { parent: other.ref }),
      ),
    );
    expect(moveRes2.status).toBe(200);
    await expectCountersTrue(s.projectId);

    // An archive worked out under one parent, while the task was moved elsewhere.
    const c = await sub(s, parent, "C");
    const archiveRes = await api(
      `/tasks/${c.ref}/archive`,
      {},
      racingD1(env.DB, "update task set archived_at", () =>
        api(`/tasks/${c.ref}/reparent`, { parent: other.ref }),
      ),
    );
    expect(archiveRes.status).toBe(200);
    await expectCountersTrue(s.projectId);

    // A re-parent worked out while the task was not done, and it was finished meanwhile.
    const d = await sub(s, parent, "D");
    const reparentRes = await api(
      `/tasks/${d.ref}/reparent`,
      { parent: other.ref },
      racingD1(env.DB, "update task set parent_id", () =>
        api(`/tasks/${d.ref}/move`, { columnId: s.done }),
      ),
    );
    expect(reparentRes.status).toBe(200);
    await expectCountersTrue(s.projectId);
  });

  it("keeps counters true after a random run of creates, moves and re-parents", async () => {
    const s = await setup();
    const tasks: ApiTask[] = [];
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    for (let i = 0; i < 30; i++) {
      const op = tasks.length < 3 ? 0 : rand(3);
      if (op === 0) {
        const parent = tasks.length > 0 && rand(2) ? tasks[rand(tasks.length)] : undefined;
        const res = await call(
          req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/tasks`, {
            method: "POST",
            cookie: s.t.member.cookie,
            body: {
              title: `T${i}`,
              ...(parent ? { parent: parent.ref } : {}),
              ...(rand(2) ? { columnId: s.done } : {}),
            },
          }),
        );
        if (res.status === 201) tasks.push((await json<{ task: ApiTask }>(res)).task);
      } else if (op === 1) {
        const task = tasks[rand(tasks.length)] as ApiTask;
        await call(
          req(`/api/workspaces/${s.t.workspaceId}/tasks/${task.ref}/move`, {
            method: "POST",
            cookie: s.t.member.cookie,
            body: { columnId: rand(2) ? s.done : s.todo },
          }),
        );
      } else {
        const task = tasks[rand(tasks.length)] as ApiTask;
        const parent = rand(3) === 0 ? null : (tasks[rand(tasks.length)] as ApiTask);
        await reparent(s, task, parent);
      }
    }
    await expectCountersTrue(s.projectId);
  });
});

describe("the board setting", () => {
  it("shows subtasks as cards only when the project asks for it", async () => {
    const s = await setup();
    const top = await createTask(s.t, s.key, { title: "Top" });
    await sub(s, top, "Child");
    expect((await columnTasks(s.t, s.key, s.todo)).map((x) => x.title)).toEqual(["Top"]);
    const res = await call(
      req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}`, {
        method: "PATCH",
        cookie: s.t.member.cookie,
        body: { showSubtasksOnBoard: true },
      }),
    );
    expect(res.status).toBe(200);
    const cards = await columnTasks(s.t, s.key, s.todo);
    expect(cards.map((x) => x.title)).toEqual(["Top", "Child"]);
    expect(cards[1]?.ancestors.map((a) => a.ref)).toEqual([top.ref]);
  });
});

describe("budgets", () => {
  it("stays within its query budgets (subtask create 4, reparent 5, project patch 4)", async () => {
    const s = await setup();
    const a = await createTask(s.t, s.key, { title: "A" });
    const b = await createTask(s.t, s.key, { title: "B" });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(`/api/workspaces/${s.t.workspaceId}/projects`, { cookie: s.t.member.cookie }));
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}/tasks`, {
          method: "POST",
          cookie: s.t.member.cookie,
          body: { title: "Sub", parent: a.ref },
        }),
      ),
    );
    await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/tasks/${b.ref}/reparent`, {
          method: "POST",
          cookie: s.t.member.cookie,
          body: { parent: a.ref },
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${s.t.workspaceId}/projects/${s.key}`, {
          method: "PATCH",
          cookie: s.t.member.cookie,
          body: { name: "Renamed" },
        }),
      ),
    );
  });
});

/**
 * A D1 binding that lets another request commit just before the first batch containing `marker`,
 * i.e. between a write's read and its batch: the race a guard has to survive.
 */
function racingD1(inner: D1Database, marker: string, race: () => Promise<unknown>): D1Database {
  let prepared: string[] = [];
  let raced = false;
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (query: string) => {
          prepared.push(query);
          return target.prepare(query);
        };
      }
      if (prop === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          if (!raced && prepared.some((q) => q.includes(marker))) {
            raced = true;
            await race();
          }
          prepared = [];
          return target.batch(statements);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
