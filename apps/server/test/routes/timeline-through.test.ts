/** Feature 006 research R7: `through` loads from the newest entry down to a deep-linked one. */
import { env } from "cloudflare:workers";
import { TIMELINE_THROUGH_LIMIT } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { newId } from "../../src/lib/ids";
import { seedEvents } from "../support/comments";
import { call, callWith, json, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Page {
  items: { sequence: number }[];
  nextCursor: string | null;
}

async function busyTask(events: number) {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Busy" });
  const base = Date.now();
  const rows = Array.from({ length: events }, (_, i) => ({
    id: newId(),
    workspace_id: t.workspaceId,
    project_id: project.id,
    subject_type: "task" as const,
    subject_id: task.id,
    sequence: i + 2,
    action: "task.updated",
    actor_id: t.member.id,
    via: "app" as const,
    changes: JSON.stringify({ priority: "high" }),
    created_at: base + i,
  }));
  await seedEvents(rows);
  const path = `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`;
  const get = async (q: string) =>
    json<Page>(await call(req(`${path}${q}`, { cookie: t.viewer.cookie })));
  return { t, path, get, newest: events + 1 };
}

describe("timeline through", () => {
  it("returns every entry down to the target, then a cursor for older ones", async () => {
    const { get, newest } = await busyTask(120);
    const page = await get("?through=10");
    expect(page.items[0]?.sequence).toBe(newest);
    expect(page.items.at(-1)?.sequence).toBe(10);
    expect(page.items).toHaveLength(newest - 10 + 1);
    const older = await get(`?cursor=${encodeURIComponent(page.nextCursor as string)}`);
    expect(older.items.map((i) => i.sequence)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it("returns a normal page when the target is recent", async () => {
    const { get, newest } = await busyTask(80);
    const page = await get(`?through=${newest - 3}`);
    expect(page.items).toHaveLength(50);
    expect(page.nextCursor).not.toBeNull();
  });

  it("stops at the cap", async () => {
    const { get } = await busyTask(TIMELINE_THROUGH_LIMIT + 20);
    const page = await get("?through=2");
    expect(page.items).toHaveLength(TIMELINE_THROUGH_LIMIT);
    expect(page.nextCursor).not.toBeNull();
  });

  it("keeps the timeline budget of 4", async () => {
    const { t, path } = await busyTask(10);
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.viewer.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(req(`${path}?through=3`, { cookie: t.viewer.cookie })),
    );
    expect(res.status).toBe(200);
  });
});
