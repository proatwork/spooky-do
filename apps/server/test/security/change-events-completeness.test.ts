/**
 * Feature 003 FR-030 and constitution IV: every successful write to a project, task or assignee
 * records a change event attributed to its author, and a refused write records none.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";

async function eventCount(): Promise<number> {
  const row = await getDb(env.DB)
    .k.selectFrom("change_event")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

describe("change events (FR-030)", () => {
  it("are written by every successful write, credited to the actor, and not by refused ones", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const parent = await createTask(t, project.key, { title: "Parent" });
    const task = await createTask(t, project.key, { title: "Task" });
    const ws = `/api/workspaces/${t.workspaceId}`;
    const writes: [string, string, unknown, string][] = [
      ["POST", `${ws}/projects`, { name: "Another", key: "ANO" }, t.member.cookie],
      ["PATCH", `${ws}/projects/${project.key}`, { name: "Renamed" }, t.member.cookie],
      ["POST", `${ws}/projects/${project.key}/tasks`, { title: "New" }, t.member.cookie],
      ["PATCH", `${ws}/tasks/${task.ref}`, { title: "Edited" }, t.member.cookie],
      ["PUT", `${ws}/tasks/${task.ref}/assignees`, { userIds: [t.member.id] }, t.member.cookie],
      ["POST", `${ws}/tasks/${task.ref}/move`, { columnId: "wfc_done" }, t.member.cookie],
      ["POST", `${ws}/tasks/${task.ref}/reparent`, { parent: parent.ref }, t.member.cookie],
      ["POST", `${ws}/tasks/${parent.ref}/archive`, {}, t.member.cookie],
      ["POST", `${ws}/tasks/${parent.ref}/restore`, {}, t.member.cookie],
      ["POST", `${ws}/projects/${project.key}/archive`, {}, t.admin.cookie],
      ["POST", `${ws}/projects/${project.key}/restore`, {}, t.admin.cookie],
    ];
    for (const [method, path, body, cookie] of writes) {
      const before = await eventCount();
      const res = await call(req(path, { method, cookie, body }));
      expect(res.status, `${method} ${path}`).toBeLessThan(300);
      expect(await eventCount(), `${method} ${path}`).toBeGreaterThan(before);
    }
    const actors = await getDb(env.DB)
      .k.selectFrom("change_event")
      .select(["actor_id", "via"])
      .where("workspace_id", "=", t.workspaceId)
      .execute();
    expect(
      actors.every((a) => [t.member.id, t.admin.id].includes(a.actor_id) && a.via === "app"),
    ).toBe(true);

    // A refused write leaves no trace.
    const before = await eventCount();
    const refused = await call(
      req(`${ws}/tasks/${task.ref}`, {
        method: "PATCH",
        cookie: t.viewer.cookie,
        body: { title: "No" },
      }),
    );
    expect(refused.status).toBe(403);
    const cycle = await call(
      req(`${ws}/tasks/${parent.ref}/reparent`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { parent: task.ref },
      }),
    );
    expect(cycle.status).toBe(422);
    expect(await eventCount()).toBe(before);
  });
});
