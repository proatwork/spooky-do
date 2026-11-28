/** The Worker's queue and scheduled handlers (feature 006 research R1, R9, R10). */
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import {
  EMAIL_QUEUE_NAME,
  type QueueMessage,
  queue,
  RETENTION_CRON,
  SWEEP_CRON,
  scheduled,
} from "../../src/jobs/handlers";
import { EmailSendError, setProviderSender } from "../../src/ports/email";
import { comment, mention } from "../support/comments";
import { saveEmailSetup } from "../support/email";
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

describe("the email queue (feature 007 research R5)", () => {
  function message(body: unknown) {
    return { body, ack: vi.fn(), retry: vi.fn(), attempts: 1, id: "m", timestamp: new Date() };
  }

  function emailBatch(messages: ReturnType<typeof message>[]) {
    return {
      queue: EMAIL_QUEUE_NAME,
      messages,
      ackAll: vi.fn(),
      retryAll: vi.fn(),
    } as unknown as MessageBatch<QueueMessage>;
  }

  it("acks or retries each message on its own and never throws the batch", async () => {
    const restore = setProviderSender(() => ({
      send: async () => {
        throw new EmailSendError(false, "Down", 42);
      },
    }));
    const t = await team();
    await saveEmailSetup(t.admin.id);
    const now = Date.now();
    await env.DB.prepare(
      "insert into email_delivery (id, user_id, recipient, kind, period_key, period_start, period_end, status, created_at, updated_at) values ('handlerdelivery', ?, 'x@example.com', 'digest', 'daily:2099-01-01', 0, ?, 'pending', ?, ?)",
    )
      // The period runs to an hour from now, so the mention below falls inside it.
      .bind(t.admin.id, now + 3_600_000, now, now)
      .run();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Queue email" });
    await comment(t, task.ref, `Hi ${mention(t.admin)}`);
    await settle();
    const gone = message({ kind: "send", deliveryId: "nope" });
    const failing = message({ kind: "send", deliveryId: "handlerdelivery" });
    const broken = message({ kind: "send", deliveryId: 42 });
    const batch = emailBatch([gone, failing, broken]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(queue(batch, env)).resolves.toBeUndefined();
    expect(gone.ack).toHaveBeenCalledOnce();
    expect(failing.retry).toHaveBeenCalledWith({ delaySeconds: 42 });
    expect(failing.ack).not.toHaveBeenCalled();
    expect(batch.ackAll).not.toHaveBeenCalled();
    restore();
    vi.restoreAllMocks();
  });

  it("acks a scan", async () => {
    const scan = message({ kind: "scan" });
    await queue(emailBatch([scan]), env);
    expect(scan.ack).toHaveBeenCalledOnce();
  });

  it("the minute cron enqueues a digest scan on every fifth minute only", async () => {
    const q = fakeQueue();
    const fakeEnv = { ...env, EMAIL_QUEUE: q.binding } as unknown as Env;
    const at = (iso: string) =>
      ({ cron: SWEEP_CRON, scheduledTime: Date.parse(iso), noRetry() {} }) as ScheduledController;
    await scheduled(at("2026-11-30T08:04:00Z"), fakeEnv);
    expect(q.sent).toEqual([]);
    await scheduled(at("2026-11-30T08:05:00Z"), fakeEnv);
    expect(q.sent).toEqual([{ kind: "scan" }]);
    await scheduled({ ...at("2026-11-30T03:15:00Z"), cron: RETENTION_CRON }, fakeEnv);
    expect(q.sent).toEqual([{ kind: "scan" }]);
  });
});
