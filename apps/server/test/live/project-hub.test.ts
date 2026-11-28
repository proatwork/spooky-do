/** Feature 003 User Story 6: the project hub (contracts/live-channel.md "Project hub", FR-032). */
import { env, exports } from "cloudflare:workers";
import { LIVE_CLOSE_RECHECK, LIVE_CLOSE_SESSION_ENDED } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { comment, deleteComment, editComment } from "../support/comments";
import { call, ORIGIN, req, signedInUser, signIn } from "../support/fixtures";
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

  it("tells others about new, edited and deleted comments, never the author's session", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Talk" });
    const path = hubPath(t.workspaceId, project.id);
    const watcher = await openLive(t.viewer.cookie, path);
    const actor = await openLive(t.member.cookie, path);
    const c = await comment(t, task.ref, "Hello");
    const base = { projectId: project.id, projectKey: project.key, ref: task.ref, commentId: c.id };
    expect(await watcher.next()).toMatchObject({ type: "COMMENT_CREATED", ...base });
    await editComment(t, c.id, "Hello again");
    expect(await watcher.next()).toMatchObject({ type: "COMMENT_UPDATED", ...base });
    await deleteComment(t, c.id);
    expect(await watcher.next()).toMatchObject({ type: "COMMENT_DELETED", ...base });
    // Comment text never travels on the channel.
    expect(JSON.stringify(watcher.messages)).not.toContain("Hello");
    expect(actor.messages).toEqual([]);
    for (const s of [watcher, actor]) s.close();
  });

  it("closes a person's sockets when they leave the workspace or are deactivated", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const path = hubPath(t.workspaceId, project.id);
    const member = await openLive(t.member.cookie, path);
    const viewer = await openLive(t.viewer.cookie, path);
    const removed = await call(
      req(`/api/workspaces/${t.workspaceId}/members/${t.member.id}`, {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect(removed.status).toBe(204);
    await waitFor(() => member.closed !== null);
    // Asked to reconnect, and the upgrade now refuses them.
    expect(member.closed?.code).toBe(LIVE_CLOSE_RECHECK);
    expect((await upgrade(path, { origin: ORIGIN, cookie: t.member.cookie })).status).toBe(404);
    // Nobody else is cut off.
    expect(viewer.closed).toBeNull();

    const da = await signedInUser({ role: "deployment_admin" });
    const deactivated = await call(
      req(`/api/admin/users/${t.viewer.id}/deactivate`, {
        method: "POST",
        cookie: da.cookie,
        body: {},
      }),
    );
    expect(deactivated.status).toBe(200);
    await waitFor(() => viewer.closed !== null);
    expect(viewer.closed?.code).toBe(LIVE_CLOSE_SESSION_ENDED);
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

async function waitFor(done: () => boolean, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}
