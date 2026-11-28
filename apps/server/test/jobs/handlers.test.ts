/** The Worker's queue and scheduled handlers (feature 006 research R1, R9, R10). */
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { queue, RETENTION_CRON, SWEEP_CRON, scheduled } from "../../src/jobs/handlers";
import { comment, mention } from "../support/comments";
import { notificationsOf, settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

const controller = (cron: string) =>
  ({ cron, scheduledTime: Date.now(), noRetry() {} }) as ScheduledController;

function fakeQueue() {
  const sent: unknown[] = [];
  return {
    sent,
    binding: { send: async (m: unknown) => void sent.push(m), sendBatch: async () => {} },
  };
}

describe("queue()", () => {
  it("drains the outbox once for a whole batch and acks it", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Queue" });
    await comment(t, task.ref, `Hi ${mention(t.admin)}`);
    const ackAll = vi.fn();
    const batch = {
      queue: "ppm-events",
      messages: [],
      ackAll,
      retryAll: vi.fn(),
    } as unknown as MessageBatch<{ kind: "drain" }>;
    await queue(batch, env);
    expect(ackAll).toHaveBeenCalledOnce();
    expect((await notificationsOf(t.admin.id)).length).toBe(1);
  });
});

describe("scheduled()", () => {
  it("the sweep wakes the drain only for events older than 30 s", async () => {
    await settle();
    const q = fakeQueue();
    const fakeEnv = { ...env, EVENTS: q.binding } as unknown as Env;
    await scheduled(controller(SWEEP_CRON), fakeEnv);
    expect(q.sent).toEqual([]);

    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Stale" });
    await settle();
    await env.DB.prepare(
      "update change_event set delivered_at = null, created_at = created_at - 60000 where subject_id = ?",
    )
      .bind(task.id)
      .run();
    await scheduled(controller(SWEEP_CRON), fakeEnv);
    expect(q.sent).toEqual([{ kind: "drain" }]);
    await settle();
  });

  it("the daily run deletes notifications older than 30 days", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Old" });
    await comment(t, task.ref, `Hi ${mention(t.admin)}`);
    await settle();
    await env.DB.prepare(
      "update notification set last_event_at = last_event_at - ?1, first_event_at = first_event_at - ?1 where user_id = ?2",
    )
      .bind(31 * 24 * 60 * 60_000, t.admin.id)
      .run();
    await scheduled(controller(RETENTION_CRON), env);
    expect(await notificationsOf(t.admin.id)).toEqual([]);
  });
});
