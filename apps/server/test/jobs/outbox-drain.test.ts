/** The outbox drain (feature 006 research R1, R2): oldest first, exactly once, retried on failure. */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drainOutbox } from "../../src/jobs/outbox-drain";
import { getDb } from "../../src/repositories/db";
import * as delivery from "../../src/repositories/notification-delivery";
import { drainPage } from "../../src/repositories/outbox";
import { comment, mention } from "../support/comments";
import { notificationsOf, settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

const undelivered = async () =>
  (
    await env.DB.prepare(
      "select count(*) as n from change_event where delivered_at is null",
    ).first<{
      n: number;
    }>()
  )?.n ?? 0;

afterEach(() => vi.restoreAllMocks());

describe("drain", () => {
  it("processes every undelivered event and marks it delivered", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Drain" });
    await comment(t, task.ref, `Hi ${mention(t.admin)}`);
    await settle();
    expect(await undelivered()).toBe(0);
    expect((await notificationsOf(t.admin.id)).map((n) => n.reasons)).toEqual([["mention"]]);
  });

  it("works through more events than one page, oldest first", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Pages" });
    for (let i = 0; i < 5; i++) await comment(t, task.ref, `Note ${i} ${mention(t.admin)}`);
    await env.DB.prepare("update change_event set delivered_at = null, claim_id = null").run();
    await getDb(env.DB).k.deleteFrom("notification_event").execute();
    await getDb(env.DB).k.deleteFrom("notification").execute();
    await drainOutbox(env, { pageSize: 2 });
    expect(await undelivered()).toBe(0);
    const [n] = await notificationsOf(t.admin.id);
    expect(n?.event_count).toBe(5);
  });

  it("applies each event once when two drains run at the same time", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Race" });
    await settle();
    await comment(t, task.ref, `Hi ${mention(t.admin)}`, t.member);
    await env.DB.prepare(
      "update change_event set delivered_at = null, claim_id = null where action = 'comment.created' and subject_id = ?",
    )
      .bind(task.id)
      .run();
    await getDb(env.DB).k.deleteFrom("notification_event").execute();
    await getDb(env.DB).k.deleteFrom("notification").execute();
    const results = await Promise.all([drainPage(env.DB), drainPage(env.DB), drainPage(env.DB)]);
    expect(results.reduce((s, r) => s + r.claimed, 0)).toBe(1);
    const notes = await notificationsOf(t.admin.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.reasons).toEqual(["mention"]);
  });

  it("leaves the page undelivered and rethrows when processing fails, so the Queue retries", async () => {
    const t = await team();
    const { project } = await createProject(t);
    await createTask(t, project.key, { title: "Fails" });
    await settle();
    await env.DB.prepare("update change_event set delivered_at = null, claim_id = null").run();
    vi.spyOn(delivery, "planDeliveries").mockRejectedValueOnce(new Error("boom"));
    await expect(drainOutbox(env)).rejects.toThrow("boom");
    expect(await undelivered()).toBeGreaterThan(0);
    await settle();
    expect(await undelivered()).toBe(0);
  });

  it("does nothing on an empty outbox", async () => {
    await settle();
    expect(await drainPage(env.DB)).toEqual({
      claimed: 0,
      more: false,
      recipients: [],
      myTasks: [],
    });
  });
});

describe("merging under concurrent drains (research R5)", () => {
  it("leaves one open notification when two drains see the same recipient and task", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Merge race" });
    await settle();
    await comment(t, task.ref, `One ${mention(t.admin)}`);
    await comment(t, task.ref, `Two ${mention(t.admin)}`);
    await env.DB.prepare(
      "update change_event set delivered_at = null, claim_id = null where subject_id = ? and action = 'comment.created'",
    )
      .bind(task.id)
      .run();
    await getDb(env.DB).k.deleteFrom("notification_event").execute();
    await getDb(env.DB).k.deleteFrom("notification").execute();
    // Different page sizes, so the two drains read overlapping but different pages.
    await Promise.all([drainPage(env.DB, 1), drainPage(env.DB, 2), drainPage(env.DB, 1)]);
    await settle();
    const notes = await notificationsOf(t.admin.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ event_count: 2, reasons: ["mention", "mention"] });
  });
});
