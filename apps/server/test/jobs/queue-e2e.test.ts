/**
 * Change → outbox → Queue → consumer, through the real `EVENTS` binding (constitution XI,
 * feature 006 research R9). Nothing here drains by hand.
 */
import { describe, expect, it, vi } from "vitest";
import { EMAIL_QUEUE_MAX_RETRIES } from "../../src/jobs/handlers";
import wrangler from "../../wrangler.jsonc?raw";
import { comment, mention } from "../support/comments";
import { notificationsOf } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

describe("the outbox Queue", () => {
  it("turns a posted mention into a notification within 5 seconds", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Queue e2e" });
    await comment(t, task.ref, `Look ${mention(t.admin)}`);
    await vi.waitFor(
      async () =>
        expect((await notificationsOf(t.admin.id)).map((n) => n.reasons)).toEqual([["mention"]]),
      { timeout: 5000, interval: 100 },
    );
  });

  it("is configured for latency, retries and a dead-letter queue", () => {
    const config = JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, "")) as {
      queues: {
        producers: { binding: string; queue: string }[];
        consumers: Record<string, unknown>[];
      };
      triggers: { crons: string[] };
    };
    expect(config.queues.producers).toEqual([
      { binding: "EVENTS", queue: "ppm-events" },
      { binding: "EMAIL_QUEUE", queue: "ppm-email" },
      { binding: "WORKFLOW_QUEUE", queue: "ppm-workflow" },
      { binding: "PLUGIN_QUEUE", queue: "ppm-plugins" },
      { binding: "BACKUP_QUEUE", queue: "ppm-backups" },
    ]);
    // Feature 015 research R3: one backup step at a time; the job records the last attempt itself.
    expect(config.queues.consumers[4]).toMatchObject({
      queue: "ppm-backups",
      max_batch_size: 1,
      max_retries: 5,
      max_concurrency: 1,
      dead_letter_queue: "ppm-backups-dlq",
    });
    // Feature 011 research R7: wake-ups only; retries live on the delivery rows.
    expect(config.queues.consumers[3]).toMatchObject({
      queue: "ppm-plugins",
      max_batch_timeout: 0,
      dead_letter_queue: "ppm-plugins-dlq",
    });
    // Feature 009 research R5: one message and one consumer at a time, so re-maps never overlap.
    expect(config.queues.consumers[2]).toMatchObject({
      queue: "ppm-workflow",
      max_batch_size: 1,
      max_concurrency: 1,
      dead_letter_queue: "ppm-workflow-dlq",
    });
    expect(config.queues.consumers[0]).toMatchObject({
      queue: "ppm-events",
      max_batch_timeout: 0,
      max_retries: 5,
      max_concurrency: 1,
      dead_letter_queue: "ppm-events-dlq",
    });
    // Feature 007 research R5: small batches, per-message retries, its own dead-letter queue.
    expect(config.queues.consumers[1]).toMatchObject({
      queue: "ppm-email",
      max_batch_size: 10,
      max_retries: EMAIL_QUEUE_MAX_RETRIES,
      max_concurrency: 2,
      dead_letter_queue: "ppm-email-dlq",
    });
    expect(config.triggers.crons).toEqual(["* * * * *", "17 3 * * *"]);
  });
});
