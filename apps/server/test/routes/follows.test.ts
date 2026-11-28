/** Feature 006 FR-002, FR-031: following and unfollowing by hand. */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req } from "../support/fixtures";
import { follow, followState, settle } from "../support/notifications";
import { changeEvents, createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Follow" });
  await settle();
  return { t, task, key: project.key };
}

const followEvents = async (taskId: string) =>
  (await changeEvents(taskId)).filter(
    (e) => e.action === "task.followed" || e.action === "task.unfollowed",
  );

describe("follow routes", () => {
  it("lets every role follow and unfollow, recording only real changes", async () => {
    const { t, task } = await setup();
    for (const who of [t.viewer, t.member, t.admin]) {
      const on = await follow(t, task.ref, true, who);
      expect(on.status).toBe(200);
      expect(await json(on)).toEqual({ following: true });
      expect(await followState(task.id, who.id)).toBe("following");
    }
    expect((await follow(t, task.ref, true, t.viewer)).status).toBe(200);
    expect((await follow(t, task.ref, false, t.viewer)).status).toBe(200);
    expect((await follow(t, task.ref, false, t.viewer)).status).toBe(200);
    expect(await followState(task.id, t.viewer.id)).toBe("unfollowed");
    const events = await followEvents(task.id);
    // The member created the task, so already followed it: no event for that "follow".
    expect(events.map((e) => [e.action, e.actor_id])).toEqual([
      ["task.followed", t.viewer.id],
      ["task.followed", t.admin.id],
      ["task.unfollowed", t.viewer.id],
    ]);
  });

  it("works on archived tasks", async () => {
    const { t, task } = await setup();
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    expect((await follow(t, task.ref, true, t.viewer)).status).toBe(200);
  });

  it("is NOT_FOUND for tasks in another workspace or that don't exist", async () => {
    const { t, task } = await setup();
    const other = await team();
    expect((await follow(other, task.ref, true, other.member)).status).toBe(404);
    expect((await follow(t, `${task.ref.split("-")[0]}-999`, true)).status).toBe(404);
    expect((await follow(t, task.ref, true, t.outsider)).status).toBe(404);
  });

  it("shows `following` on the task read and keeps follow events out of the timeline", async () => {
    const { t, task } = await setup();
    const read = async () =>
      json<{ following: boolean }>(
        await call(
          req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, { cookie: t.viewer.cookie }),
        ),
      );
    expect((await read()).following).toBe(false);
    await follow(t, task.ref, true, t.viewer);
    expect((await read()).following).toBe(true);
    const timeline = await json<{ items: { action: string }[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    expect(timeline.items.map((i) => i.action)).not.toContain("task.followed");
  });

  it("stays within budget: 3 for follow and unfollow", async () => {
    const { t, task } = await setup();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.viewer.cookie }));
    const path = `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/follow`;
    expect(
      (
        await expectBudget(counter, 3, () =>
          run(req(path, { method: "PUT", cookie: t.viewer.cookie })),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await expectBudget(counter, 3, () =>
          run(req(path, { method: "DELETE", cookie: t.viewer.cookie })),
        )
      ).status,
    ).toBe(200);
  });
});
