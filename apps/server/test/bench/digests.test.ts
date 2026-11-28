/**
 * Feature 007 at the spec's defined size (Performance and Query Budget, SC-001): 5,000 people due
 * at the same 08:00 are claimed in bounded scans, each once; one digest over 5,000 notifications
 * is built in 3 queries.
 */

import { env } from "cloudflare:workers";
import { DIGEST_MAX_ENTRIES, DIGEST_SCAN_CLAIM_LIMIT } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { type EmailJob, scanDigests, sendDigest } from "../../src/jobs/digests";
import { comment, mention } from "../support/comments";
import { fakeProvider, saveEmailSetup } from "../support/email";
import { notificationsOf, settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";
import { countingD1 } from "../support/query-budget";

const PEOPLE = 5000;
const NOTIFICATIONS = 5000;
/** Session-free jobs: the setup, the due people and one batch per scan. */
const SCAN_QUERIES = 3;
/** Context, entries, people and columns; then the delivery's outcome. */
const SEND_QUERIES = 4;

function fakeQueue() {
  const sent: EmailJob[] = [];
  return {
    sent,
    binding: {
      send: async (m: EmailJob) => void sent.push(m),
      sendBatch: async (ms: { body: EmailJob }[]) => void sent.push(...ms.map((m) => m.body)),
    },
  };
}

describe("digests at the defined size", () => {
  it("claims 5,000 people due at once in scans of 100, each once", async () => {
    const t = await team();
    await saveEmailSetup(t.admin.id);
    const now = Date.now();
    const iso = new Date(now).toISOString();
    await env.DB.prepare(`update "user" set "digestFrequency" = 'off'`).run();
    await env.DB.batch([
      env.DB.prepare(
        `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${PEOPLE})
         insert into "user" (id, name, email, "createdAt", "updatedAt", "digestFrequency", "digestDueAt")
         select 'bench' || printf('%027d', i), 'Bench ' || i, 'bench' || i || '@example.com', ?1, ?1,
           'daily', ?2 from k`,
      ).bind(iso, now - 60_000),
      env.DB.prepare(
        `insert into member (id, "organizationId", "userId", role, "createdAt")
         select 'm' || substr(id, 2), ?1, id, 'member', ?2 from "user" where id like 'bench%'`,
      ).bind(t.workspaceId, iso),
    ]);

    const counting = countingD1(env.DB);
    const queue = fakeQueue();
    const workerEnv = { ...env, DB: counting.db, EMAIL_QUEUE: queue.binding } as unknown as Env;
    let scans = 0;
    let claimed = 0;
    const started = performance.now();
    for (;;) {
      counting.reset();
      queue.sent.length = 0;
      claimed += await scanDigests(workerEnv, now);
      scans++;
      expect(counting.count()).toBeLessThanOrEqual(SCAN_QUERIES);
      if (!queue.sent.some((m) => m.kind === "scan")) break;
      expect(scans).toBeLessThan(PEOPLE / DIGEST_SCAN_CLAIM_LIMIT + 2);
    }
    const elapsed = performance.now() - started;
    console.log(JSON.stringify({ people: PEOPLE, scans, claimed, scanMs: Math.round(elapsed) }));
    expect(claimed).toBe(PEOPLE);
    expect(scans).toBe(PEOPLE / DIGEST_SCAN_CLAIM_LIMIT);
    const { results } = await env.DB.prepare(
      "select count(*) as n, count(distinct user_id) as people from email_delivery where kind = 'digest'",
    ).all<{ n: number; people: number }>();
    expect(results[0]).toEqual({ n: PEOPLE, people: PEOPLE });
  });

  it("builds one digest over 5,000 notifications within its queries", async () => {
    const t = await team();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Busy" });
    await comment(t, task.ref, `Look ${mention(t.admin)}`);
    await settle();
    const [n] = await notificationsOf(t.admin.id);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${NOTIFICATIONS - 1})
         insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at,
           last_event_at, event_count, read_at, ever_read, created_at)
         select 'big' || printf('%029d', i), user_id, workspace_id, task_id, kind,
           first_event_at - i * 10, last_event_at - i * 10, event_count, null, 0, created_at
         from notification, k where id = ?1`,
      ).bind(n?.id),
      env.DB.prepare(
        `insert into notification_event (notification_id, change_event_id, reason, at)
         select c.id, e.change_event_id, e.reason, e.at from notification c
         join notification_event e on e.notification_id = ?1 where c.id like 'big%'`,
      ).bind(n?.id),
      env.DB.prepare(
        `insert into email_delivery (id, user_id, recipient, kind, period_key, period_start,
           period_end, status, created_at, updated_at)
         values ('benchdelivery', ?1, 'x@example.com', 'digest', 'daily:2099-01-01', 0, ?2,
           'pending', ?3, ?3)`,
      ).bind(t.admin.id, now + 60_000, now),
    ]);

    const counting = countingD1(env.DB);
    const started = performance.now();
    const outcome = await sendDigest({ ...env, DB: counting.db } as Env, "benchdelivery", now);
    const elapsed = performance.now() - started;
    console.log(JSON.stringify({ notifications: NOTIFICATIONS, sendMs: Math.round(elapsed) }));
    expect(outcome).toEqual({ done: "sent" });
    expect(counting.count()).toBeLessThanOrEqual(SEND_QUERIES);
    expect(fake.sent[0]?.text.match(/mentioned you in a comment/g)).toHaveLength(
      DIGEST_MAX_ENTRIES,
    );
    expect(fake.sent[0]?.subject).toMatch(/^5000 updates in /);
  });
});
