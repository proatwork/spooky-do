/** Feature 006 User Story 6: per-type settings (FR-022, FR-023, data-model.md `notification_setting.type`). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { comment, mention } from "../support/comments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import {
  assign,
  follow,
  moveTo,
  notificationsOf,
  patchTask,
  settle,
} from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const path = "/api/me/notification-settings";
const get = async (who: TestUser) =>
  json<Record<string, boolean>>(await call(req(path, { cookie: who.cookie })));
const put = (who: TestUser, body: unknown) =>
  call(req(path, { method: "PUT", cookie: who.cookie, body }));

const ALL_ON = { comment: true, status: true, priority: true, due_date: true, archived: true };

describe("notification settings", () => {
  it("are all on by default and change one type at a time", async () => {
    const t = await team();
    expect(await get(t.viewer)).toEqual(ALL_ON);
    const res = await put(t.viewer, { status: false, priority: false });
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ ...ALL_ON, status: false, priority: false });
    expect(await json(await put(t.viewer, { priority: true }))).toEqual({
      ...ALL_ON,
      status: false,
    });
    // Only the caller's.
    expect(await get(t.member)).toEqual(ALL_ON);
  });

  it("refuses turning off mentions or assignments, and unknown types", async () => {
    const t = await team();
    for (const body of [{ mention: false }, { assigned: false }]) {
      const res = await put(t.viewer, body);
      expect(res.status).toBe(422);
      expect(((await json(res)) as { details: unknown }).details).toEqual({ reason: "alwaysOn" });
    }
    expect((await put(t.viewer, { loud: false })).status).toBe(422);
    expect((await put(t.viewer, { status: "off" })).status).toBe(422);
  });

  it("stops only the types turned off; mentions and assignments still arrive", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Settings" });
    await follow(t, task.ref, true, t.viewer);
    await settle();
    await put(t.viewer, {
      status: false,
      comment: false,
      priority: false,
      due_date: false,
      archived: false,
    });
    await moveTo(t, task.ref, columns.find((c) => c.category === "in_progress")?.id as string);
    await patchTask(t, task.ref, { priority: "urgent", dueDate: "2026-12-12" });
    await comment(t, task.ref, "Quiet please");
    await settle();
    expect(await notificationsOf(t.viewer.id)).toEqual([]);
    await comment(t, task.ref, `Except you ${mention(t.viewer)}`);
    await assign(t, task.ref, [t.viewer.id]);
    await settle();
    expect((await notificationsOf(t.viewer.id))[0]?.reasons).toEqual(["mention", "assigned"]);
    await put(t.viewer, { comment: true });
    await comment(t, task.ref, "Back on");
    await settle();
    expect((await notificationsOf(t.viewer.id)).flatMap((n) => n.reasons)).toContain("comment");
  });

  it("stays within budget 3", async () => {
    const t = await team();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.viewer.cookie }));
    await expectBudget(counter, 3, () => run(req(path, { cookie: t.viewer.cookie })));
    await expectBudget(counter, 3, () =>
      run(req(path, { method: "PUT", cookie: t.viewer.cookie, body: { status: false } })),
    );
  });
});
