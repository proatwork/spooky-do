/** Feature 006 User Story 2: following and update notifications (FR-001, FR-003, FR-006, FR-007, FR-012). */
import { describe, expect, it } from "vitest";
import { comment, deleteComment, editComment, mention } from "../support/comments";
import { call, req } from "../support/fixtures";
import {
  assign,
  follow,
  followState,
  moveTo,
  notificationsOf,
  patchTask,
  settle,
} from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

async function setup() {
  const t = await team();
  const { project, columns } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Updates" }, t.member);
  await settle();
  const column = (category: string) => columns.find((c) => c.category === category)?.id as string;
  return { t, task, key: project.key, column };
}

const archive = (
  t: Awaited<ReturnType<typeof setup>>["t"],
  ref: string,
  action: "archive" | "restore",
) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/${action}`, {
      method: "POST",
      cookie: t.admin.cookie,
    }),
  );

describe("following", () => {
  it("creator, assignee, commenter and mentioned person follow automatically", async () => {
    const { t, task } = await setup();
    expect(await followState(task.id, t.member.id)).toBe("following");
    await assign(t, task.ref, [t.admin.id]);
    await comment(t, task.ref, `Thoughts, ${mention(t.viewer)}?`, t.admin);
    await settle();
    for (const u of [t.admin, t.viewer]) expect(await followState(task.id, u.id)).toBe("following");
  });

  it("an unfollowed person isn't followed again by commenting, but still gets mentions", async () => {
    const { t, task } = await setup();
    await follow(t, task.ref, false, t.admin);
    await comment(t, task.ref, "Me again", t.admin);
    await settle();
    expect(await followState(task.id, t.admin.id)).toBe("unfollowed");
    await comment(t, task.ref, `Ping ${mention(t.admin)}`, t.member);
    await comment(t, task.ref, "Another", t.member);
    await settle();
    expect((await notificationsOf(t.admin.id)).map((n) => n.reasons)).toEqual([["mention"]]);
  });
});

describe("update notifications", () => {
  it("tells followers about comments, status, priority, due date, archive and restore", async () => {
    const { t, task, column } = await setup();
    await comment(t, task.ref, "First", t.admin);
    expect((await moveTo(t, task.ref, column("in_progress"), t.admin)).status).toBe(200);
    expect(
      (await patchTask(t, task.ref, { priority: "high", dueDate: "2026-12-24" }, t.admin)).status,
    ).toBe(200);
    await settle();
    expect((await notificationsOf(t.member.id))[0]?.reasons).toEqual([
      "comment",
      "status",
      "due_date",
      "priority",
    ]);
    expect((await archive(t, task.ref, "archive")).status).toBe(200);
    expect((await archive(t, task.ref, "restore")).status).toBe(200);
    await settle();
    expect((await notificationsOf(t.member.id))[0]?.reasons).toEqual([
      "comment",
      "status",
      "due_date",
      "priority",
      "archived",
      "restored",
    ]);
  });

  it("merges changes by two people into one notification, without the follower's own", async () => {
    const { t, task, column } = await setup();
    await follow(t, task.ref, true, t.viewer);
    await moveTo(t, task.ref, column("in_progress"), t.admin);
    await patchTask(t, task.ref, { priority: "low" }, t.member);
    await comment(t, task.ref, "Done soon", t.member);
    await patchTask(t, task.ref, { dueDate: "2026-12-31" }, t.admin);
    await settle();
    const notes = await notificationsOf(t.viewer.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ kind: "update", event_count: 4 });
    // The member's own changes don't count for the member.
    expect((await notificationsOf(t.member.id))[0]?.reasons).toEqual(["status", "due_date"]);
  });

  it("titles, descriptions, parents, reorders, comment edits and deletions notify nobody", async () => {
    const { t, task, key, column } = await setup();
    const parent = await createTask(t, key, { title: "Parent" }, t.admin);
    await follow(t, task.ref, true, t.viewer);
    await settle();
    const c = await comment(t, task.ref, "Typo", t.member);
    await settle();
    const before = (await notificationsOf(t.viewer.id))[0]?.event_count;
    await patchTask(t, task.ref, { title: "Renamed", description: "New words" }, t.admin);
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/reparent`, {
        method: "POST",
        cookie: t.admin.cookie,
        body: { parent: parent.ref },
      }),
    );
    await moveTo(t, task.ref, column("todo"), t.admin);
    await editComment(t, c.id, "Fixed", t.member);
    await deleteComment(t, c.id, t.member);
    await settle();
    const notes = await notificationsOf(t.viewer.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.event_count).toBe(before);
  });

  it("archiving a parent tells each subtask's followers once; following doesn't cascade", async () => {
    const { t, task, key } = await setup();
    const child = await createTask(t, key, { title: "Child", parent: task.ref }, t.admin);
    await follow(t, child.ref, true, t.member);
    await follow(t, task.ref, true, t.viewer);
    await settle();
    await comment(t, child.ref, "On the child", t.admin);
    await settle();
    // Following the parent says nothing about the child.
    expect(await notificationsOf(t.viewer.id)).toEqual([]);
    await archive(t, task.ref, "archive");
    await settle();
    const viewer = await notificationsOf(t.viewer.id);
    expect(viewer.map((n) => [n.task_id, n.reasons])).toEqual([[task.id, ["archived"]]]);
    const member = await notificationsOf(t.member.id);
    const archived = member.filter((n) => n.reasons.includes("archived")).map((n) => n.task_id);
    expect(archived.sort()).toEqual([task.id, child.id].sort());
  });
});
