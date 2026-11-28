/** Feature 006 User Story 4 and research R8: per-person live messages. */
import { describe, expect, it } from "vitest";
import { comment, mention } from "../support/comments";
import { call, json, req, signIn } from "../support/fixtures";
import { openLive } from "../support/live";
import { assign, moveTo, settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

const waitFor = async <T>(
  socket: Awaited<ReturnType<typeof openLive>>,
  pred: (m: unknown) => m is T,
) => {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const found = (socket.messages as unknown[]).find(pred);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`no matching message; got ${JSON.stringify(socket.messages)}`);
};

type Changed = { type: "NOTIFICATIONS_CHANGED"; unreadCount: number };
const isChanged = (m: unknown): m is Changed => (m as Changed).type === "NOTIFICATIONS_CHANGED";
type MyTasks = { type: "MY_TASKS_CHANGED"; workspaceId: string };
const isMyTasks = (m: unknown): m is MyTasks => (m as MyTasks).type === "MY_TASKS_CHANGED";

describe("notification pushes", () => {
  it("tells the recipient's open screens the new unread count after the drain", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Live" });
    await settle();
    const socket = await openLive(t.admin.cookie);
    await comment(t, task.ref, `Look ${mention(t.admin)}`);
    await settle();
    expect((await waitFor(socket, isChanged)).unreadCount).toBe(1);
    socket.close();
  });

  it("read states reach the person's other sessions, not the one that acted", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Two tabs" });
    await comment(t, task.ref, `Look ${mention(t.admin)}`);
    await settle();
    const otherCookie = await signIn(t.admin.email);
    const acting = await openLive(t.admin.cookie);
    const other = await openLive(otherCookie);
    await new Promise((r) => setTimeout(r, 50));
    acting.messages.length = 0;
    other.messages.length = 0;
    const page = await json<{ items: { id: string }[] }>(
      await call(req("/api/me/notifications", { cookie: t.admin.cookie })),
    );
    await call(
      req(`/api/me/notifications/${page.items[0]?.id}/read`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    expect((await waitFor(other, isChanged)).unreadCount).toBe(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(acting.messages.filter(isChanged)).toEqual([]);
    acting.close();
    other.close();
  });

  it("tells current and removed assignees, actor included, that My tasks changed", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const task = await createTask(t, project.key, {
      title: "Mine",
      assigneeIds: [t.member.id, t.viewer.id],
    });
    await settle();
    const actor = await openLive(t.member.cookie);
    const removed = await openLive(t.viewer.cookie);
    await assign(t, task.ref, [t.member.id]);
    await settle();
    expect((await waitFor(removed, isMyTasks)).workspaceId).toBe(t.workspaceId);
    await moveTo(t, task.ref, columns.find((c) => c.category === "done")?.id as string);
    await settle();
    expect((await waitFor(actor, isMyTasks)).workspaceId).toBe(t.workspaceId);
    actor.close();
    removed.close();
  });
});
