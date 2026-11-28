/** Feature 006 User Story 1: mentions, assignments and unassignments (FR-004, FR-005, FR-008). */
import { describe, expect, it } from "vitest";
import { comment, editComment, mention } from "../support/comments";
import { assign, followState, notificationsOf, settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Direct" });
  await settle();
  return { t, task, key: project.key };
}

const reasons = async (userId: string) => (await notificationsOf(userId)).map((n) => n.reasons);

describe("direct notifications", () => {
  it("tells the person mentioned in a new comment, who then follows the task", async () => {
    const { t, task } = await setup();
    await comment(t, task.ref, `Can you check, ${mention(t.admin)}?`);
    await settle();
    expect(await reasons(t.admin.id)).toEqual([["mention"]]);
    expect(await followState(task.id, t.admin.id)).toBe("following");
  });

  it("tells people an edit adds, once, and keeps notifications when a mention is removed", async () => {
    const { t, task } = await setup();
    const c = await comment(t, task.ref, `Hi ${mention(t.admin)}`);
    await settle();
    expect(
      (await editComment(t, c.id, `Hi ${mention(t.admin)} and ${mention(t.viewer)}`)).status,
    ).toBe(200);
    await settle();
    expect(await reasons(t.viewer.id)).toEqual([["mention"]]);
    expect(await reasons(t.admin.id)).toEqual([["mention"]]);
    expect((await editComment(t, c.id, "Never mind")).status).toBe(200);
    await settle();
    expect(await reasons(t.admin.id)).toEqual([["mention"]]);
    expect(await reasons(t.viewer.id)).toEqual([["mention"]]);
  });

  it("tells people assigned at creation and later, and people unassigned", async () => {
    const { t, key } = await setup();
    const created = await createTask(t, key, { title: "With people", assigneeIds: [t.admin.id] });
    await settle();
    expect(await reasons(t.admin.id)).toEqual([["assigned"]]);
    expect((await assign(t, created.ref, [t.viewer.id])).status).toBe(200);
    await settle();
    expect(await reasons(t.viewer.id)).toEqual([["assigned"]]);
    // Unassigned within 5 minutes of being assigned: one direct notification.
    expect((await notificationsOf(t.admin.id))[0]?.reasons).toEqual(["assigned", "unassigned"]);
  });

  it("never tells people about their own mentions and assignments", async () => {
    const { t, task } = await setup();
    await comment(t, task.ref, `Note to self ${mention(t.member)}`);
    expect((await assign(t, task.ref, [t.member.id])).status).toBe(200);
    await settle();
    expect(await notificationsOf(t.member.id)).toEqual([]);
  });

  it("merges two mentions in a minute into one notification", async () => {
    const { t, task } = await setup();
    await comment(t, task.ref, `One ${mention(t.admin)}`);
    await comment(t, task.ref, `Two ${mention(t.admin)}`);
    await settle();
    const notes = await notificationsOf(t.admin.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      kind: "direct",
      event_count: 2,
      reasons: ["mention", "mention"],
    });
  });

  it("reaches Viewers, and people who don't follow the task", async () => {
    const { t, task } = await setup();
    expect(await followState(task.id, t.viewer.id)).toBeNull();
    await comment(t, task.ref, `FYI ${mention(t.viewer)}`);
    expect((await assign(t, task.ref, [t.viewer.id])).status).toBe(200);
    await settle();
    expect((await notificationsOf(t.viewer.id))[0]?.reasons).toEqual(["mention", "assigned"]);
  });
});

describe("membership at the time of the change (research R6)", () => {
  it("doesn't tell someone about a change made before they rejoined", async () => {
    const { t, task } = await setup();
    const { env } = await import("cloudflare:workers");
    await comment(t, task.ref, `Before ${mention(t.viewer)}`);
    // The viewer leaves and rejoins before the drain runs (a retry or a stalled queue).
    await env.DB.prepare(
      `update member set "createdAt" = ? where "userId" = ? and "organizationId" = ?`,
    )
      .bind(new Date(Date.now() + 60_000).toISOString(), t.viewer.id, t.workspaceId)
      .run();
    await settle();
    expect(await notificationsOf(t.viewer.id)).toEqual([]);
  });
});
