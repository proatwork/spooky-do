/** Feature 003 User Story 6: the project hub (contracts/live-channel.md "Project hub", FR-032). */
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, ORIGIN, req, signIn } from "../support/fixtures";
import { openLive } from "../support/live";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const hubPath = (workspaceId: string, projectId: string) =>
  `/ws/project/${workspaceId}/${projectId}`;

const upgrade = (path: string, headers: Record<string, string>) =>
  exports.default.fetch(
    new Request(`${ORIGIN}${path}`, { headers: { upgrade: "websocket", ...headers } }),
  );

describe("project hub", () => {
  it("refuses upgrades without a session, from another origin, or for another workspace's project", async () => {
    const t = await team();
    const other = await team();
    const { project } = await createProject(t);
    const path = hubPath(t.workspaceId, project.id);
    expect((await upgrade(path, { origin: ORIGIN })).status).toBe(401);
    expect(
      (await upgrade(path, { origin: "https://evil.test", cookie: t.member.cookie })).status,
    ).toBe(403);
    expect((await upgrade(path, { origin: ORIGIN, cookie: t.outsider.cookie })).status).toBe(404);
    const { project: foreign } = await createProject(other);
    expect(
      (
        await upgrade(hubPath(t.workspaceId, foreign.id), {
          origin: ORIGIN,
          cookie: t.member.cookie,
        })
      ).status,
    ).toBe(404);
    expect((await upgrade(path, { origin: ORIGIN, cookie: t.viewer.cookie })).status).toBe(101);
  });

  it("tells everyone watching about a change, except the session that made it", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const path = hubPath(t.workspaceId, project.id);
    const watcher = await openLive(t.viewer.cookie, path);
    const actor = await openLive(t.member.cookie, path);
    const task = await createTask(t, project.key, { title: "Live" });
    expect(await watcher.next()).toMatchObject({
      type: "TASK_CREATED",
      projectId: project.id,
      projectKey: project.key,
      ref: task.ref,
    });

    const archive = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archive.status).toBe(200);
    expect(await watcher.next()).toMatchObject({
      type: "TASK_ARCHIVED",
      ref: task.ref,
      byName: t.member.name,
    });

    // The actor's own session got nothing; another session of the same person does.
    expect(actor.messages).toEqual([]);
    const secondSession = await openLive(await signIn(t.member.email), path);
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/restore`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(await secondSession.next()).toMatchObject({ type: "TASK_RESTORED", ref: task.ref });
    expect(actor.messages).toEqual([]);
    for (const s of [watcher, actor, secondSession]) s.close();
  });

  it("connects within its budget (3)", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const { callWith } = await import("../support/fixtures");
    const counter = countingD1(env.DB);
    const run = () =>
      callWith(
        new Request(`${ORIGIN}${hubPath(t.workspaceId, project.id)}`, {
          headers: { upgrade: "websocket", cookie: t.member.cookie, origin: ORIGIN },
        }),
        { DB: counter.db },
      );
    await run();
    await expectBudget(counter, 3, run);
  });
});
