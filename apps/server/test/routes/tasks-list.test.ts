/** Feature 003 FR-020, FR-022: the list view's children pages, sorted among siblings. */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req } from "../support/fixtures";
import { type ApiTask, createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function list(
  t: Awaited<ReturnType<typeof team>>,
  key: string,
  query: string,
): Promise<{ items: ApiTask[]; nextCursor: string | null }> {
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks?${query}`, {
      cookie: t.viewer.cookie,
    }),
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return json(res);
}

describe("list view pages", () => {
  it("lists top-level tasks, or one task's children, sorted by any field within the parent", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const key = project.key;
    const b = await createTask(t, key, { title: "banana" });
    const a = await createTask(t, key, { title: "Apple", columnId: columns[2]?.id });
    await createTask(t, key, { title: "child z", parent: a.ref });
    await createTask(t, key, { title: "child y", parent: a.ref });
    const patch = (ref: string, body: unknown) =>
      call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${ref}`, {
          method: "PATCH",
          cookie: t.member.cookie,
          body,
        }),
      );
    await patch(b.ref, { priority: "urgent", dueDate: "2026-01-02" });
    await patch(a.ref, { priority: "low" });

    const titles = async (q: string) => (await list(t, key, q)).items.map((x) => x.title);
    expect(await titles("parent=root")).toEqual(["banana", "Apple"]);
    expect(await titles("parent=root&sort=title")).toEqual(["Apple", "banana"]);
    expect(await titles("parent=root&sort=priority&order=desc")).toEqual(["banana", "Apple"]);
    expect(await titles("parent=root&sort=status")).toEqual(["banana", "Apple"]);
    expect(await titles("parent=root&sort=dueDate")).toEqual(["banana", "Apple"]);
    expect(await titles(`parent=${a.ref}&sort=title`)).toEqual(["child y", "child z"]);
  });

  it("pages with a cursor under any sort", async () => {
    const t = await team();
    const { project } = await createProject(t);
    for (let i = 0; i < 55; i++)
      await createTask(t, project.key, { title: `T${String(i).padStart(2, "0")}` });
    const first = await list(t, project.key, "sort=title&order=desc");
    expect(first.items).toHaveLength(50);
    const second = await list(
      t,
      project.key,
      `sort=title&order=desc&cursor=${encodeURIComponent(first.nextCursor as string)}`,
    );
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items].map((x) => x.title);
    expect(all).toEqual(
      Array.from({ length: 55 }, (_, i) => `T${String(54 - i).padStart(2, "0")}`),
    );
  });

  it("answers not-found for another workspace's project, and stays within budget 3", async () => {
    const t = await team();
    const other = await team();
    const { project } = await createProject(t);
    const res = await call(
      req(`/api/workspaces/${other.workspaceId}/projects/${project.key}/tasks`, {
        cookie: other.member.cookie,
      }),
    );
    expect(res.status).toBe(404);
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(`/api/workspaces/${t.workspaceId}/projects`, { cookie: t.member.cookie }));
    await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/tasks?parent=root`, {
          cookie: t.member.cookie,
        }),
      ),
    );
  });
});
