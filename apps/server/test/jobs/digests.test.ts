/**
 * Digest scan and send (feature 007 User Story 1, research R4, R5, R7; FR-012, FR-015,
 * FR-019, FR-021–FR-023, FR-028, FR-029). Real notifications from the API, a fake provider and
 * a fake queue binding; the database is real.
 */

import { env } from "cloudflare:workers";
import { DIGEST_MAX_ENTRIES, DIGEST_SCAN_CLAIM_LIMIT, EMAIL_RETRY_DELAYS_S } from "@ppm/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { type EmailJob, scanDigests, sendDigest } from "../../src/jobs/digests";
import { verifyUnsubscribeToken } from "../../src/lib/unsubscribe-token";
import { getDb } from "../../src/repositories/db";
import { comment, mention } from "../support/comments";
import { APP_URL, fakeProvider, permanent, saveEmailSetup, temporary } from "../support/email";
import { addMember, createWorkspace, testConfig } from "../support/fixtures";
import { notificationsOf, settle } from "../support/notifications";
import { createProject, createTask, type Team, team } from "../support/projects";

const HOUR = 3_600_000;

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

function envWith(queue: ReturnType<typeof fakeQueue>) {
  return { ...env, EMAIL_QUEUE: queue.binding } as unknown as Env;
}

/** Only these people take part in a scan: everyone else in the file is turned off. */
async function onlyDigestsFor(...userIds: string[]) {
  await env.DB.prepare(
    `update "user" set "digestFrequency" = 'off' where id not in (select value from json_each(?))`,
  )
    .bind(JSON.stringify(userIds))
    .run();
}

async function setDue(userId: string, dueAt: number | null, frequency = "daily") {
  await env.DB.prepare(`update "user" set "digestDueAt" = ?, "digestFrequency" = ? where id = ?`)
    .bind(dueAt, frequency, userId)
    .run();
}

async function dueAt(userId: string): Promise<number | null> {
  const r = await env.DB.prepare(`select "digestDueAt" as d from "user" where id = ?`)
    .bind(userId)
    .first<{ d: number | null }>();
  return r?.d ?? null;
}

async function deliveries(userId: string) {
  return getDb(env.DB)
    .k.selectFrom("email_delivery")
    .selectAll()
    .where("user_id", "=", userId)
    .where("kind", "=", "digest")
    .execute();
}

/** Moves a person's notifications back in time, keeping when they were created. */
async function age(userId: string, ms: number) {
  await env.DB.prepare(
    "update notification set last_event_at = last_event_at - ?1, first_event_at = first_event_at - ?1 where user_id = ?2",
  )
    .bind(ms, userId)
    .run();
}

/** Bo (the team admin) gets `n` mentions on one task each, from the member. */
async function mentions(t: Team, n: number, title = "Task") {
  const { project } = await createProject(t);
  const tasks = [];
  for (let i = 0; i < n; i++) {
    const task = await createTask(t, project.key, { title: `${title} ${i + 1}` });
    await comment(t, task.ref, `Look ${mention(t.admin)}`);
    tasks.push(task);
  }
  await settle();
  return tasks;
}

/** A team whose admin, Bo, is due now with notifications from the last hour. */
async function dueTeam(n = 1) {
  const t = await team();
  await mentions(t, n);
  const now = Date.now();
  await age(t.admin.id, 2 * 60_000);
  await setDue(t.admin.id, now - 60_000);
  await onlyDigestsFor(t.admin.id);
  return { t, now };
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from email_delivery"),
    env.DB.prepare("delete from notification_email_setting"),
  ]);
});

describe("the scan", () => {
  it("schedules people with no due time yet without sending (research R3)", async () => {
    const t = await team();
    await saveEmailSetup(t.admin.id);
    await setDue(t.admin.id, null);
    await onlyDigestsFor(t.admin.id);
    const q = fakeQueue();
    const now = Date.now();
    expect(await scanDigests(envWith(q), now)).toBe(0);
    expect(q.sent).toEqual([]);
    expect(await dueAt(t.admin.id)).toBeGreaterThan(now);
    expect(await deliveries(t.admin.id)).toEqual([]);
  });

  it("claims a due person once, advances their time, and enqueues one send", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const q = fakeQueue();
    expect(await scanDigests(envWith(q), now)).toBe(1);
    const [row] = await deliveries(t.admin.id);
    expect(row).toMatchObject({ status: "pending", kind: "digest", attempts: 0 });
    expect(row?.period_key).toMatch(/^daily:\d{4}-\d{2}-\d{2}$/);
    expect(row?.period_end).toBe(now - 60_000);
    expect(row?.period_start).toBe(now - 60_000 - 24 * HOUR);
    expect(q.sent).toEqual([{ kind: "send", deliveryId: row?.id }]);
    expect(await dueAt(t.admin.id)).toBeGreaterThan(now);
    const setup = await getDb(env.DB)
      .k.selectFrom("email_setup")
      .select("last_run_at")
      .executeTakeFirstOrThrow();
    expect(setup.last_run_at).toBe(now);
  });

  it("claims each period once even when two scans run at the same time (FR-022)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const q1 = fakeQueue();
    const q2 = fakeQueue();
    await Promise.all([scanDigests(envWith(q1), now), scanDigests(envWith(q2), now)]);
    expect(q1.sent.length + q2.sent.length).toBe(1);
    expect(await deliveries(t.admin.id)).toHaveLength(1);
    // The same due time again (a stale read) claims nothing new.
    await setDue(t.admin.id, now - 60_000);
    const q3 = fakeQueue();
    expect(await scanDigests(envWith(q3), now)).toBe(0);
  });

  it("claims nothing while email is off, but moves due times on (FR-012)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id, { enabled: false });
    const q = fakeQueue();
    expect(await scanDigests(envWith(q), now)).toBe(0);
    expect(await deliveries(t.admin.id)).toEqual([]);
    expect(await dueAt(t.admin.id)).toBeGreaterThan(now);
  });

  it("does nothing at all when email isn't set up", async () => {
    const { t, now } = await dueTeam();
    await env.DB.prepare("delete from email_setup").run();
    expect(await scanDigests(envWith(fakeQueue()), now)).toBe(0);
    expect(await dueAt(t.admin.id)).toBe(now - 60_000);
  });

  it("skips deactivated people and people in no workspace (FR-023)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    await env.DB.prepare(`update "user" set banned = 1 where id = ?`).bind(t.admin.id).run();
    await setDue(t.outsider.id, now - 60_000);
    await onlyDigestsFor(t.admin.id, t.outsider.id);
    const q = fakeQueue();
    expect(await scanDigests(envWith(q), now)).toBe(0);
    expect(await dueAt(t.admin.id)).toBeGreaterThan(now);
    expect(await dueAt(t.outsider.id)).toBeGreaterThan(now);
    await env.DB.prepare(`update "user" set banned = 0 where id = ?`).bind(t.admin.id).run();
  });

  it("continues in another scan when more than one claim's worth is due", async () => {
    const t = await team();
    await saveEmailSetup(t.admin.id);
    const now = Date.now();
    const ids = Array.from({ length: DIGEST_SCAN_CLAIM_LIMIT + 1 }, (_, i) =>
      `scan${i}${"x".repeat(26)}`.slice(0, 32),
    );
    const iso = new Date(now).toISOString();
    for (let i = 0; i < ids.length; i += 10) {
      await env.DB.batch(
        ids
          .slice(i, i + 10)
          .map((id) =>
            env.DB.prepare(
              `insert into "user" (id, name, email, "createdAt", "updatedAt", "digestDueAt") values (?, ?, ?, ?, ?, null)`,
            ).bind(id, id, `${id}@example.com`, iso, iso),
          ),
      );
    }
    await onlyDigestsFor(...ids);
    const q = fakeQueue();
    await scanDigests(envWith(q), now);
    expect(q.sent).toEqual([{ kind: "scan" }]);
    const q2 = fakeQueue();
    await scanDigests(envWith(q2), now);
    expect(q2.sent).toEqual([]);
  });
});

describe("the scan, when things go wrong (review findings)", () => {
  it("sends no backlog for a due time more than a period old", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    await setDue(t.admin.id, now - 25 * HOUR);
    const q = fakeQueue();
    expect(await scanDigests(envWith(q), now)).toBe(0);
    expect(await deliveries(t.admin.id)).toEqual([]);
    expect(await dueAt(t.admin.id)).toBeGreaterThan(now);
  });

  it("claims nothing when a settings save moved the due time after the scan read it", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const { advanceAndClaim, duePeople } = await import("../../src/repositories/digests");
    const [person] = await duePeople(env.DB, now);
    if (!person) throw new Error("not due");
    await setDue(t.admin.id, now + HOUR);
    const claimedIds = await advanceAndClaim(
      env.DB,
      [{ person, nextDueAt: now + 24 * HOUR }],
      [
        {
          deliveryId: "movedclaim",
          person,
          periodKey: "daily:moved",
          period: { start: 0, end: person.dueAt as number },
        },
      ],
      now,
    );
    expect(claimedIds).toEqual([]);
    expect(await deliveries(t.admin.id)).toEqual([]);
    expect(await dueAt(t.admin.id)).toBe(now + HOUR);
  });

  it("puts claims back when their sends can't be enqueued, so a retry claims them again", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const failing = {
      ...env,
      EMAIL_QUEUE: {
        send: async () => {},
        sendBatch: async () => {
          throw new Error("queue down");
        },
      },
    } as unknown as Env;
    await expect(scanDigests(failing, now)).rejects.toThrow("queue down");
    expect(await deliveries(t.admin.id)).toEqual([]);
    expect(await dueAt(t.admin.id)).toBe(now - 60_000);
    const q = fakeQueue();
    expect(await scanDigests(envWith(q), now)).toBe(1);
  });
});

/** Claims Bo's digest and returns its delivery ID. */
async function claimed(now: number): Promise<string> {
  const q = fakeQueue();
  await scanDigests(envWith(q), now);
  const job = q.sent[0];
  if (job?.kind !== "send") throw new Error("nothing claimed");
  return job.deliveryId;
}

describe("the send", () => {
  it("sends the unread notifications of the period with one-click unsubscribe (US1, FR-024)", async () => {
    const { t, now } = await dueTeam(3);
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const id = await claimed(now);
    expect(await sendDigest(env, id, now)).toEqual({ done: "sent" });
    expect(fake.sent).toHaveLength(1);
    const email = fake.sent[0];
    expect(email?.to).toBe(t.admin.email);
    expect(email?.subject).toBe(`3 updates in ${testConfig().appName} since yesterday`);
    expect(email?.idempotencyKey).toBe(id);
    expect(email?.text.match(/mentioned you in a comment/g)).toHaveLength(3);
    const header = email?.headers["List-Unsubscribe"] ?? "";
    expect(email?.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const token = /\/api\/unsubscribe\/([^>]+)>/.exec(header)?.[1] ?? "";
    expect(header.startsWith(`<${APP_URL}/api/unsubscribe/`)).toBe(true);
    expect(await verifyUnsubscribeToken(testConfig().authSecret, token)).toBe(t.admin.id);
    expect(email?.text).toContain(`${APP_URL}/unsubscribe/${token}`);
    const [row] = await deliveries(t.admin.id);
    expect(row).toMatchObject({
      status: "sent",
      attempts: 1,
      provider: "resend",
      provider_message_id: "msg-1",
      entry_count: 3,
      error: null,
    });
    // FR-021: read states are untouched.
    expect((await notificationsOf(t.admin.id)).every((n) => n.read_at === null)).toBe(true);
  });

  it("does nothing for a delivery that was already sent (at-least-once delivery)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const id = await claimed(now);
    await sendDigest(env, id, now);
    expect(await sendDigest(env, id, now)).toEqual({ done: "skipped" });
    expect(fake.sent).toHaveLength(1);
  });

  it("leaves out notifications already read (US1 scenario 3)", async () => {
    const { t, now } = await dueTeam(3);
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const [first, second] = await notificationsOf(t.admin.id);
    await env.DB.prepare("update notification set read_at = ?, ever_read = 1 where id in (?, ?)")
      .bind(now, first?.id, second?.id)
      .run();
    await sendDigest(env, await claimed(now), now);
    expect(fake.sent[0]?.subject).toBe(`1 update in ${testConfig().appName} since yesterday`);
  });

  it("sends nothing and logs nothing when the digest would be empty (FR-019)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    await age(t.admin.id, 30 * HOUR); // before the period
    const id = await claimed(now);
    expect(await sendDigest(env, id, now)).toEqual({ done: "dropped" });
    expect(fake.sent).toEqual([]);
    expect(await deliveries(t.admin.id)).toEqual([]);
  });

  it("drops a waiting digest when email was turned off meanwhile (spec Edge Cases)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const id = await claimed(now);
    await saveEmailSetup(t.admin.id, { enabled: false });
    expect(await sendDigest(env, id, now)).toEqual({ done: "dropped" });
    expect(fake.sent).toEqual([]);
    expect(await deliveries(t.admin.id)).toEqual([]);
  });

  it("drops it when the person unsubscribed meanwhile", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const id = await claimed(now);
    await setDue(t.admin.id, null, "off");
    expect(await sendDigest(env, id, now)).toEqual({ done: "dropped" });
    expect(fake.sent).toEqual([]);
  });

  it("leaves out types turned off for email, which stay in the inbox (US3 scenario 4)", async () => {
    const { t, now } = await dueTeam(2);
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    await env.DB.prepare(
      "insert into notification_email_setting (user_id, type, updated_at) values (?, 'mention', ?)",
    )
      .bind(t.admin.id, now)
      .run();
    expect(await sendDigest(env, await claimed(now), now)).toEqual({ done: "dropped" });
    expect(fake.sent).toEqual([]);
    expect(await notificationsOf(t.admin.id)).toHaveLength(2);
  });

  it("leaves out workspaces the person left (US1 scenario 7)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const id = await claimed(now);
    // Bo stays in another workspace, so he still gets digests, but not this one's news.
    const other = await createWorkspace();
    await addMember(other.id, t.admin.id, "member");
    await env.DB.prepare(`delete from member where "userId" = ? and "organizationId" = ?`)
      .bind(t.admin.id, t.workspaceId)
      .run();
    const fake = fakeProvider();
    expect(await sendDigest(env, id, now)).toEqual({ done: "dropped" });
    expect(fake.sent).toEqual([]);
  });

  it("lists the newest 50 and counts the rest (US1 scenario 5, FR-018)", async () => {
    const { t, now } = await dueTeam(1);
    await saveEmailSetup(t.admin.id);
    const [n] = await notificationsOf(t.admin.id);
    // 79 copies of the one notification, a second apart, all in the period.
    await env.DB.prepare(
      `with recursive k(i) as (select 1 union all select i + 1 from k where i < 79)
       insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at,
         last_event_at, event_count, read_at, ever_read, created_at)
       select 'copy' || printf('%028d', i), user_id, workspace_id, task_id, kind,
         first_event_at - i * 1000, last_event_at - i * 1000, event_count, null, 0, created_at
       from notification, k where id = ?`,
    )
      .bind(n?.id)
      .run();
    await env.DB.prepare(
      `insert into notification_event (notification_id, change_event_id, reason, at)
       select c.id, e.change_event_id, e.reason, e.at from notification c
       join notification_event e on e.notification_id = ? where c.id like 'copy%'`,
    )
      .bind(n?.id)
      .run();
    const fake = fakeProvider();
    await sendDigest(env, await claimed(now), now);
    const email = fake.sent[0];
    expect(email?.subject).toBe(`80 updates in ${testConfig().appName} since yesterday`);
    expect(email?.text.match(/mentioned you in a comment/g)).toHaveLength(DIGEST_MAX_ENTRIES);
    expect(email?.text).toContain("And 30 more. Open your inbox");
  });

  it("goes to the address the person has when it's sent", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const id = await claimed(now);
    const changed = `new-${t.admin.email}`;
    await env.DB.prepare(`update "user" set email = ? where id = ?`)
      .bind(changed, t.admin.id)
      .run();
    await sendDigest(env, id, now);
    expect(fake.sent[0]?.to).toBe(changed);
    expect((await deliveries(t.admin.id))[0]?.recipient).toBe(changed);
    await env.DB.prepare(`update "user" set email = ? where id = ?`)
      .bind(t.admin.email, t.admin.id)
      .run();
  });

  it("fails at once when the provider refuses for good (FR-029)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    fake.next.push(permanent("Invalid `to` field."));
    expect(await sendDigest(env, await claimed(now), now)).toEqual({ done: "failed" });
    expect((await deliveries(t.admin.id))[0]).toMatchObject({
      status: "failed",
      attempts: 1,
      error: "Invalid `to` field.",
    });
  });

  it("retries temporary failures with growing waits, then fails on the fifth (FR-028)", async () => {
    const { t, now } = await dueTeam();
    await saveEmailSetup(t.admin.id);
    const fake = fakeProvider();
    const id = await claimed(now);
    fake.next.push(
      temporary(),
      temporary("Rate limited", 7),
      temporary(),
      temporary(),
      temporary("Down"),
    );
    expect(await sendDigest(env, id, now)).toEqual({ retryAfterS: EMAIL_RETRY_DELAYS_S[0] });
    expect(await sendDigest(env, id, now)).toEqual({ retryAfterS: 7 });
    expect(await sendDigest(env, id, now)).toEqual({ retryAfterS: EMAIL_RETRY_DELAYS_S[2] });
    expect((await deliveries(t.admin.id))[0]).toMatchObject({
      status: "pending",
      attempts: 3,
      error: "Service unavailable",
    });
    expect(await sendDigest(env, id, now)).toEqual({ retryAfterS: EMAIL_RETRY_DELAYS_S[3] });
    expect(await sendDigest(env, id, now)).toEqual({ done: "failed" });
    expect((await deliveries(t.admin.id))[0]).toMatchObject({
      status: "failed",
      attempts: 5,
      error: "Down",
    });
    expect(fake.sent).toEqual([]);
  });
});
