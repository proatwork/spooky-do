/**
 * Merging in the database (feature 006 research R5, data-model.md `notification.event_count`,
 * `notification.ever_read`): window edges, read notifications closing, and a read that lands
 * between the drain's read and its write.
 */
import { env } from "cloudflare:workers";
import { MERGE_MAX_MS, MERGE_QUIET_MS } from "@ppm/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../../src/lib/ids";
import * as delivery from "../../src/repositories/notification-delivery";
import { drainPage } from "../../src/repositories/outbox";
import { notificationsOf, settle } from "../support/notifications";
import { createProject, createTask, type Team, team } from "../support/projects";

afterEach(() => vi.restoreAllMocks());

let seq = 1000;
/** After everyone in each test's team joined: changes from before someone joined never reach them. */
const AFTER_JOIN = Date.now() + 60_000;
async function event(
  t: Team,
  task: { id: string },
  projectId: string,
  at: number,
  mentionIds: string[],
) {
  await env.DB.prepare(
    `insert into change_event (id, workspace_id, project_id, subject_type, subject_id, sequence,
      action, actor_id, via, changes, created_at)
     values (?, ?, ?, 'task', ?, ?, 'comment.created', ?, 'app', ?, ?)`,
  )
    .bind(
      newId(),
      t.workspaceId,
      projectId,
      task.id,
      ++seq,
      t.member.id,
      JSON.stringify({ commentId: newId(), mentionIds }),
      at,
    )
    .run();
}

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Merge" });
  await settle();
  return { t, task, projectId: project.id };
}

const markAllRead = (userId: string) =>
  env.DB.prepare("update notification set read_at = 1, ever_read = 1 where user_id = ?")
    .bind(userId)
    .run();

describe("merging in the database", () => {
  it("joins within the quiet window and starts anew after it", async () => {
    const { t, task, projectId } = await setup();
    const base = AFTER_JOIN;
    await event(t, task, projectId, base, [t.admin.id]);
    await settle();
    await event(t, task, projectId, base + MERGE_QUIET_MS - 1, [t.admin.id]);
    await settle();
    expect((await notificationsOf(t.admin.id)).map((n) => n.event_count)).toEqual([2]);
    await event(t, task, projectId, base + 2 * MERGE_QUIET_MS, [t.admin.id]);
    await settle();
    expect((await notificationsOf(t.admin.id)).map((n) => n.event_count)).toEqual([1, 2]);
  });

  it("stops growing an hour after its first event", async () => {
    const { t, task, projectId } = await setup();
    const base = AFTER_JOIN;
    for (let at = base; at <= base + MERGE_MAX_MS + MERGE_QUIET_MS; at += MERGE_QUIET_MS - 1000) {
      await event(t, task, projectId, at, [t.admin.id]);
      await settle();
    }
    const notes = await notificationsOf(t.admin.id);
    expect(notes.length).toBe(2);
  });

  it("never merges into a notification that was read, even if marked unread again", async () => {
    const { t, task, projectId } = await setup();
    await event(t, task, projectId, AFTER_JOIN + 9_000_000, [t.admin.id]);
    await settle();
    await markAllRead(t.admin.id);
    await env.DB.prepare("update notification set read_at = null where user_id = ?")
      .bind(t.admin.id)
      .run();
    await event(t, task, projectId, AFTER_JOIN + 9_000_001, [t.admin.id]);
    await settle();
    expect((await notificationsOf(t.admin.id)).map((n) => n.event_count)).toEqual([1, 1]);
  });

  it("starts a new notification when the open one is read between the drain's read and write", async () => {
    const { t, task, projectId } = await setup();
    await event(t, task, projectId, AFTER_JOIN + 12_000_000, [t.admin.id]);
    await settle();
    await event(t, task, projectId, AFTER_JOIN + 12_000_001, [t.admin.id]);
    const original = delivery.planDeliveries;
    vi.spyOn(delivery, "planDeliveries").mockImplementationOnce(async (...args) => {
      const plan = await original(...args);
      await markAllRead(t.admin.id);
      return plan;
    });
    await drainPage(env.DB);
    const notes = await notificationsOf(t.admin.id);
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatchObject({ event_count: 1, read_at: null, reasons: ["mention"] });
    expect(notes[1]).toMatchObject({ event_count: 1, reasons: ["mention"] });
  });
});
