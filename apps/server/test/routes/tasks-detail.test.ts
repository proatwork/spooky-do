/** Feature 003 User Story 2: one task, edited in place (FR-008–FR-010). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, json, req, signedInUser } from "../support/fixtures";
import { type ApiTask, changeEvents, createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function oneTask() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Prepare laptop" });
  return { t, project, task };
}

const path = (t: { workspaceId: string }, ref: string, suffix = "") =>
  `/api/workspaces/${t.workspaceId}/tasks/${ref}${suffix}`;

describe("opening a task", () => {
  it("returns the task with its description, by ref in any case", async () => {
    const { t, task } = await oneTask();
    const res = await call(req(path(t, task.ref.toLowerCase()), { cookie: t.viewer.cookie }));
    expect(res.status).toBe(200);
    const body = await json<{ task: ApiTask; projectArchived: boolean }>(res);
    expect(body.task).toMatchObject({
      ref: task.ref,
      title: "Prepare laptop",
      description: "",
      priority: "none",
      dueDate: null,
      ancestors: [],
      progress: { done: 0, total: 0 },
      assignees: [],
    });
    expect(body.projectArchived).toBe(false);
  });

  it("answers not-found for unknown refs and for outsiders", async () => {
    const { t, task } = await oneTask();
    expect((await call(req(path(t, "ZZ-999"), { cookie: t.member.cookie }))).status).toBe(404);
    expect((await call(req(path(t, "not-a-ref"), { cookie: t.member.cookie }))).status).toBe(404);
    expect((await call(req(path(t, task.ref), { cookie: t.outsider.cookie }))).status).toBe(404);
  });
});

describe("editing a task", () => {
  const patch = (t: { workspaceId: string }, ref: string, cookie: string, body: unknown) =>
    call(req(path(t, ref), { method: "PATCH", cookie, body }));

  it("saves each field and records only what changed", async () => {
    const { t, task } = await oneTask();
    const res = await patch(t, task.ref, t.member.cookie, {
      title: " Prepare the laptop ",
      description: "# Steps\n- order",
      priority: "high",
      dueDate: "2026-12-04",
    });
    expect(res.status).toBe(200);
    expect((await json<{ task: ApiTask }>(res)).task).toMatchObject({
      title: "Prepare the laptop",
      description: "# Steps\n- order",
      priority: "high",
      dueDate: "2026-12-04",
    });
    const cleared = await patch(t, task.ref, t.member.cookie, { dueDate: null });
    expect((await json<{ task: ApiTask }>(cleared)).task.dueDate).toBeNull();

    const events = await changeEvents(task.id);
    expect(events.map((e) => e.action)).toEqual(["task.created", "task.updated", "task.updated"]);
    expect(JSON.parse(events[1]?.changes as string)).toEqual({
      title: "Prepare the laptop",
      fromTitle: "Prepare laptop",
      descriptionChanged: true,
      priority: "high",
      fromPriority: "none",
      dueDate: "2026-12-04",
    });
  });

  it("writes nothing when nothing changed", async () => {
    const { t, task } = await oneTask();
    await patch(t, task.ref, t.member.cookie, { title: "Prepare laptop" });
    expect((await changeEvents(task.id)).map((e) => e.action)).toEqual(["task.created"]);
  });

  it("refuses bad values, Viewers, and archived projects", async () => {
    const { t, project, task } = await oneTask();
    for (const body of [{ priority: "critical" }, { dueDate: "2026-02-30" }, { title: "" }]) {
      expect((await patch(t, task.ref, t.member.cookie, body)).status, JSON.stringify(body)).toBe(
        422,
      );
    }
    expect((await patch(t, task.ref, t.viewer.cookie, { title: "X" })).status).toBe(403);
    await getDb(env.DB)
      .k.updateTable("project")
      .set({ archived_at: Date.now(), archived_by: t.admin.id })
      .where("id", "=", project.id)
      .execute();
    const res = await patch(t, task.ref, t.member.cookie, { title: "X" });
    expect((await json(res)).code).toBe("PROJECT_ARCHIVED");
    const read = await call(req(path(t, task.ref), { cookie: t.member.cookie }));
    expect((await json<{ projectArchived: boolean }>(read)).projectArchived).toBe(true);
  });
});

describe("assignees", () => {
  const put = (t: { workspaceId: string }, ref: string, cookie: string, userIds: string[]) =>
    call(req(path(t, ref, "/assignees"), { method: "PUT", cookie, body: { userIds } }));

  it("assigns any number of workspace members and records the change", async () => {
    const { t, task } = await oneTask();
    const res = await put(t, task.ref, t.member.cookie, [t.member.id, t.admin.id, t.viewer.id]);
    expect(res.status).toBe(200);
    const assigned = (await json<{ task: ApiTask }>(res)).task.assignees;
    expect(assigned.map((a) => a.userId).sort()).toEqual(
      [t.member.id, t.admin.id, t.viewer.id].sort(),
    );
    expect(assigned.every((a) => a.inWorkspace)).toBe(true);
    const events = await changeEvents(task.id);
    expect(events.at(-1)?.action).toBe("task.assignees_changed");
  });

  it("refuses people outside the workspace with NOT_A_MEMBER", async () => {
    const { t, task } = await oneTask();
    const res = await put(t, task.ref, t.member.cookie, [t.outsider.id]);
    expect(res.status).toBe(422);
    const body = await json<{ code: string; details: { userIds: string[] } }>(res);
    expect(body.code).toBe("NOT_A_MEMBER");
    expect(body.details.userIds).toEqual([t.outsider.id]);
  });

  it("keeps someone who left the workspace, marked as no longer in it", async () => {
    const { t, task } = await oneTask();
    const leaver = await signedInUser();
    const { addMember } = await import("../support/fixtures");
    await addMember(t.workspaceId, leaver.id, "member");
    await put(t, task.ref, t.member.cookie, [leaver.id]);
    await getDb(env.DB)
      .k.deleteFrom("member")
      .where("organizationId", "=", t.workspaceId)
      .where("userId", "=", leaver.id)
      .execute();
    const res = await put(t, task.ref, t.member.cookie, [leaver.id, t.member.id]);
    expect(res.status).toBe(200);
    const assigned = (await json<{ task: ApiTask }>(res)).task.assignees;
    expect(assigned.find((a) => a.userId === leaver.id)?.inWorkspace).toBe(false);
  });

  it("stays within its query budgets (get 4, patch 4, assignees 4)", async () => {
    const { t, task } = await oneTask();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req(path(t, task.ref), { cookie: t.member.cookie }));
    await expectBudget(counter, 4, () => run(req(path(t, task.ref), { cookie: t.member.cookie })));
    await expectBudget(counter, 4, () =>
      run(
        req(path(t, task.ref), {
          method: "PATCH",
          cookie: t.member.cookie,
          body: { priority: "low" },
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/assignees`, {
          method: "PUT",
          cookie: t.member.cookie,
          body: { userIds: [t.member.id] },
        }),
      ),
    );
  });
});
