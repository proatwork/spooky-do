/**
 * Constitution XI, end to end through the real `ppm-email` Queue binding (feature 007 research
 * R5): a scheduled run on a fifth minute enqueues a scan, the consumer claims Bo's digest and
 * enqueues its send, and the send reaches the provider.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { SWEEP_CRON, scheduled } from "../../src/jobs/handlers";
import { getDb } from "../../src/repositories/db";
import { comment, mention } from "../support/comments";
import { fakeProvider, saveEmailSetup } from "../support/email";
import { settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

describe("cron → scan → queue → send", () => {
  it("delivers Bo's digest through the real queue", async () => {
    const fake = fakeProvider();
    const t = await team();
    await saveEmailSetup(t.admin.id);
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Through the queue" });
    await comment(t, task.ref, `Please check ${mention(t.admin)}`);
    await settle();
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        "update notification set last_event_at = last_event_at - 120000, first_event_at = first_event_at - 120000 where user_id = ?",
      ).bind(t.admin.id),
      env.DB.prepare(`update "user" set "digestFrequency" = 'off' where id <> ?`).bind(t.admin.id),
      env.DB.prepare(`update "user" set "digestDueAt" = ? where id = ?`).bind(
        now - 60_000,
        t.admin.id,
      ),
    ]);
    const fifthMinute = Math.floor(now / 300_000) * 300_000;
    await scheduled(
      { cron: SWEEP_CRON, scheduledTime: fifthMinute, noRetry() {} } as ScheduledController,
      env,
    );

    await vi.waitFor(
      async () => {
        const row = await getDb(env.DB)
          .k.selectFrom("email_delivery")
          .select(["status", "entry_count"])
          .where("user_id", "=", t.admin.id)
          .executeTakeFirst();
        expect(row).toEqual({ status: "sent", entry_count: 1 });
      },
      { timeout: 10_000, interval: 200 },
    );
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]?.to).toBe(t.admin.email);
    expect(fake.sent[0]?.text).toContain("Through the queue");
  });
});
