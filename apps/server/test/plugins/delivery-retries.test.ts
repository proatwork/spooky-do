/**
 * Feature 011 US2/US3 delivery mechanics (FR-008–FR-010, research R7): the worker's backoff,
 * failure after the fifth attempt, unavailable and uninstalled plugins, the log, replay and
 * retention. Rows are written directly and the worker is called with stub plugin bindings, so
 * nothing here depends on the Queue's timing.
 */
import { env } from "cloudflare:workers";
import {
  PLUGIN_DELIVERY_RETENTION_MS,
  PLUGIN_MAX_ATTEMPTS_BY_POLICY,
  PLUGIN_RETRY_DELAYS_S,
} from "@ppm/shared";
import { afterEach, describe, expect, it } from "vitest";
import { deliverDue } from "../../src/jobs/plugins";
import { runRetention } from "../../src/jobs/retention";
import { setClock } from "../../src/ports/clock";
import { call, callWith, json, req } from "../support/fixtures";
import { type ApiInstallation, installationPath, installSample } from "../support/plugins";
import { type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

/** Far ahead of real time, so the real Queue consumer never finds these rows due. */
const BASE = Date.parse("2099-01-01T00:00:00Z");
let restore: (() => void) | null = null;
function at(ms: number) {
  restore?.();
  restore = setClock({ now: () => ms });
}
afterEach(() => {
  restore?.();
  restore = null;
});

/** A plugin Worker stand-in that records what it was sent and answers as told. */
function stubPlugin(answer: (body: Record<string, unknown>) => Response | Promise<Response>) {
  const calls: Record<string, unknown>[] = [];
  const fetcher = {
    async fetch(input: RequestInfo, init?: RequestInit) {
      const request = new Request(input, init);
      const body = (await request.json()) as Record<string, unknown>;
      calls.push({ ...body, path: new URL(request.url).pathname });
      return answer(body);
    },
  };
  return { calls, fetcher };
}

const noopQueue = { send: async () => {}, sendBatch: async () => {} };

async function seedDelivery(
  installation: ApiInstallation,
  opts: { status?: string; attempts?: number; createdAt?: number; event?: string } = {},
): Promise<string> {
  const changeId = crypto.randomUUID();
  const createdAt = opts.createdAt ?? BASE;
  await env.DB.prepare(
    `insert into change_event (id, workspace_id, project_id, subject_type, subject_id, action,
      actor_id, via, changes, sequence, created_at, delivered_at)
     select ?, workspace_id, null, 'task', ?, 'task.moved', robot_user_id, 'app', '{}', 1,
       ?, ? from plugin_installation where id = ?`,
  )
    .bind(changeId, changeId, createdAt, createdAt, installation.id)
    .run();
  const id = crypto.randomUUID().replaceAll("-", "");
  const event = opts.event ?? "task.completed";
  const payload = JSON.stringify({ id: `${changeId}:${event}`, name: event });
  await env.DB.prepare(
    `insert into plugin_delivery (id, installation_id, change_event_id, event, event_version,
      idempotency_key, subject_id, sequence, payload, status, attempts, next_attempt_at,
      created_at, updated_at) values (?, ?, ?, ?, 1, ?, 'task-1', 1, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      installation.id,
      changeId,
      event,
      `${changeId}:${event}`,
      payload,
      opts.status ?? "pending",
      opts.attempts ?? 0,
      createdAt,
      createdAt,
      createdAt,
    )
    .run();
  return id;
}

async function row(id: string) {
  return env.DB.prepare(
    "select status, attempts, next_attempt_at, last_status, last_answer from plugin_delivery where id = ?",
  )
    .bind(id)
    .first<{
      status: string;
      attempts: number;
      next_attempt_at: number;
      last_status: number | null;
      last_answer: string | null;
    }>();
}

const workerEnv = (plugin: unknown) =>
  ({ ...env, PLUGIN_SAMPLE: plugin, PLUGIN_QUEUE: noopQueue }) as unknown as Env;

async function installed(): Promise<{ t: Team; installation: ApiInstallation }> {
  const t = await team();
  return { t, installation: await installSample(t, { greeting: "Hi", token: "tok-123" }) };
}

describe("delivering to plugins (US2)", () => {
  it("sends the protocol body with a fresh token and decrypted settings", async () => {
    const { t, installation } = await installed();
    const id = await seedDelivery(installation);
    const plugin = stubPlugin(() => Response.json({ ok: true }));
    at(BASE);
    await deliverDue(workerEnv(plugin.fetcher));
    expect(plugin.calls).toHaveLength(1);
    const body = plugin.calls[0] as {
      path: string;
      delivery: { id: string; attempt: number };
      installation: { id: string; workspaceId: string };
      settings: Record<string, unknown>;
      api: { baseUrl: string; token: string };
      event: { name: string };
    };
    expect(body.path).toBe("/events");
    expect(body.delivery).toEqual({ id, attempt: 1 });
    expect(body.installation).toEqual({
      id: installation.id,
      workspaceId: t.workspaceId,
      robotUserId: installation.robot.userId,
    });
    expect(body.settings).toEqual({ greeting: "Hi", token: "tok-123" });
    expect(body.api.baseUrl).toBe("https://ppm.test");
    expect(body.api.token).toMatch(/^ppm_pl\.sample\./);
    expect(body.event.name).toBe("task.completed");
    expect(await row(id)).toMatchObject({ status: "delivered", attempts: 1, last_status: 200 });
  });

  it("retries after 1, 5, 15 and 40 minutes, then fails after the fifth attempt", async () => {
    const { installation } = await installed();
    const id = await seedDelivery(installation);
    const plugin = stubPlugin(() => new Response("down for maintenance", { status: 503 }));
    let now = BASE;
    for (let attempt = 1; attempt <= PLUGIN_MAX_ATTEMPTS_BY_POLICY.standard; attempt++) {
      at(now);
      await deliverDue(workerEnv(plugin.fetcher));
      const r = await row(id);
      expect(r?.attempts).toBe(attempt);
      expect(r?.last_status).toBe(503);
      expect(r?.last_answer).toBe("down for maintenance");
      if (attempt < PLUGIN_MAX_ATTEMPTS_BY_POLICY.standard) {
        const delay = (PLUGIN_RETRY_DELAYS_S[attempt - 1] as number) * 1000;
        expect(r).toMatchObject({ status: "pending", next_attempt_at: now + delay });
        // Not due a moment before.
        at(now + delay - 1);
        await deliverDue(workerEnv(plugin.fetcher));
        expect((await row(id))?.attempts).toBe(attempt);
        now += delay;
      } else {
        expect(r?.status).toBe("failed");
      }
    }
    expect(plugin.calls).toHaveLength(PLUGIN_MAX_ATTEMPTS_BY_POLICY.standard);
    // Every attempt carried the same event, so the same idempotency key.
    expect(new Set(plugin.calls.map((c) => JSON.stringify(c.event))).size).toBe(1);
  });

  it("records a timeout and an unavailable plugin as failed attempts", async () => {
    const { installation } = await installed();
    const timedOut = await seedDelivery(installation);
    const plugin = stubPlugin(() => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    at(BASE);
    await deliverDue(workerEnv(plugin.fetcher));
    expect(await row(timedOut)).toMatchObject({
      status: "pending",
      attempts: 1,
      last_status: null,
      last_answer: "Timed out after 10 s.",
    });
    const missing = await seedDelivery(installation);
    at(BASE + 3_600_000);
    await deliverDue(workerEnv(undefined));
    expect(await row(missing)).toMatchObject({
      status: "pending",
      attempts: 1,
      last_answer:
        "This plugin isn't available in this deployment any more. Uninstall it, or ask the deployment admin.",
    });
  });

  it("claims at most 10 rows per installation, so one round fits the lease", async () => {
    const { installation } = await installed();
    const ids = [];
    for (let i = 0; i < 15; i++)
      ids.push(await seedDelivery(installation, { createdAt: BASE + 10 * 3_600_000 }));
    const plugin = stubPlugin(() => Response.json({}));
    const mine = (calls: Record<string, unknown>[]) =>
      calls.filter((c) => (c.installation as { id: string }).id === installation.id);
    at(BASE + 10 * 3_600_000);
    await deliverDue(workerEnv(plugin.fetcher));
    expect(mine(plugin.calls)).toHaveLength(10);
    await deliverDue(workerEnv(plugin.fetcher));
    expect(mine(plugin.calls)).toHaveLength(15);
  });

  it("keeps waking itself while one installation's backlog lasts", async () => {
    const { installation } = await installed();
    const when = BASE + 20 * 3_600_000;
    for (let i = 0; i < 25; i++) await seedDelivery(installation, { createdAt: when });
    const wakes: unknown[] = [];
    const queue = { send: async (m: unknown) => void wakes.push(m), sendBatch: async () => {} };
    const plugin = stubPlugin(() => Response.json({}));
    const env2 = { ...env, PLUGIN_SAMPLE: plugin.fetcher, PLUGIN_QUEUE: queue } as unknown as Env;
    at(when);
    // Each wake-up runs one more round, with no cron involved.
    let rounds = 0;
    do {
      wakes.length = 0;
      await deliverDue(env2);
      rounds++;
    } while (wakes.length > 0 && rounds < 10);
    const left = await env.DB.prepare(
      "select count(*) as n from plugin_delivery where installation_id = ? and status = 'pending'",
    )
      .bind(installation.id)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
    expect(rounds).toBe(4);
  });

  it("isn't held up by an archived workspace's waiting backlog", async () => {
    const archived = await installed();
    const when = BASE + 30 * 3_600_000;
    await env.DB.prepare(
      `with recursive k(i) as (select 1 union all select i + 1 from k where i < 600)
       insert into plugin_delivery (id, installation_id, change_event_id, event, event_version,
         idempotency_key, subject_id, sequence, payload, status, attempts, next_attempt_at,
         created_at, updated_at)
       select 'arch-' || i, ?1, ?2, 'task.completed', 1, 'k' || i, 's', 1, '{}', 'pending', 0,
         ?3 - 1000, ?3, ?3 from k`,
    )
      .bind(
        archived.installation.id,
        await seedDelivery(archived.installation, { status: "delivered" }).then(
          async (id) =>
            (
              await env.DB.prepare("select change_event_id as c from plugin_delivery where id = ?")
                .bind(id)
                .first<{ c: string }>()
            )?.c,
        ),
        when,
      )
      .run();
    await env.DB.prepare("update organization set archivedAt = ? where id = ?")
      .bind(when, archived.t.workspaceId)
      .run();
    const live = await installed();
    const waiting = await seedDelivery(live.installation, { createdAt: when });
    at(when);
    await deliverDue(workerEnv(stubPlugin(() => Response.json({})).fetcher));
    expect((await row(waiting))?.status).toBe("delivered");
  });

  it("routes ppm-plugins batches to the delivery worker", async () => {
    const { installation } = await installed();
    const when = BASE + 40 * 3_600_000;
    const id = await seedDelivery(installation, { createdAt: when });
    at(when);
    const { queue } = await import("../../src/jobs/handlers");
    let acked = false;
    await queue(
      {
        queue: "ppm-plugins",
        messages: [{ body: { kind: "deliver" }, ack() {}, retry() {} }],
        ackAll() {
          acked = true;
        },
        retryAll() {},
      } as never,
      workerEnv(stubPlugin(() => Response.json({})).fetcher),
    );
    expect(acked).toBe(true);
    expect((await row(id))?.status).toBe("delivered");
  });

  it("fails a claimed attempt that never recorded an answer instead of retrying it forever", async () => {
    const { installation } = await installed();
    const id = await seedDelivery(installation, {
      attempts: PLUGIN_MAX_ATTEMPTS_BY_POLICY.standard,
    });
    at(BASE);
    await deliverDue(workerEnv(stubPlugin(() => Response.json({})).fetcher));
    expect(await row(id)).toMatchObject({
      status: "failed",
      attempts: PLUGIN_MAX_ATTEMPTS_BY_POLICY.standard,
    });
  });

  it("stops at once for an uninstalled plugin, and waits while the workspace is archived", async () => {
    const { t, installation } = await installed();
    const pending = await seedDelivery(installation);
    await call(
      req(installationPath(t.workspaceId, installation.id), {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect(await row(pending)).toMatchObject({
      status: "failed",
      last_answer: "Uninstalled before delivery.",
    });
    const other = await installed();
    const archived = await seedDelivery(other.installation);
    await env.DB.prepare("update organization set archivedAt = ? where id = ?")
      .bind(BASE, other.t.workspaceId)
      .run();
    const plugin = stubPlugin(() => Response.json({}));
    at(BASE);
    await deliverDue(workerEnv(plugin.fetcher));
    expect(plugin.calls).toHaveLength(0);
    // Recorded, not sent, and no attempt spent (spec Edge Cases "Archived workspaces").
    expect(await row(archived)).toMatchObject({ status: "pending", attempts: 0 });
    await env.DB.prepare("update organization set archivedAt = null where id = ?")
      .bind(other.t.workspaceId)
      .run();
    await deliverDue(workerEnv(plugin.fetcher));
    expect(await row(archived)).toMatchObject({ status: "delivered", attempts: 1 });
  });
});

describe("the delivery log and replay (US3)", () => {
  it("lists deliveries newest first, filters by status, and is for admins only", async () => {
    const { t, installation } = await installed();
    const older = await seedDelivery(installation, { status: "delivered", createdAt: BASE - 2 });
    const newer = await seedDelivery(installation, { status: "failed", createdAt: BASE - 1 });
    const path = `${installationPath(t.workspaceId, installation.id)}/deliveries`;
    const all = await json<{ items: { id: string }[] }>(
      await call(req(path, { cookie: t.admin.cookie })),
    );
    expect(all.items.map((i) => i.id)).toEqual([newer, older]);
    const failed = await json<{ items: { id: string; status: string }[] }>(
      await call(req(`${path}?status=failed`, { cookie: t.admin.cookie })),
    );
    expect(failed.items.map((i) => i.id)).toEqual([newer]);
    expect((await call(req(path, { cookie: t.member.cookie }))).status).toBe(403);
  });

  it("redelivers a failed or delivered delivery with the same idempotency key, never a pending one (012 FR-010)", async () => {
    const { t, installation } = await installed();
    const failed = await seedDelivery(installation, { status: "failed", attempts: 5 });
    const delivered = await seedDelivery(installation, { status: "delivered", attempts: 1 });
    const pending = await seedDelivery(installation, { status: "pending", attempts: 1 });
    const replay = (id: string) =>
      callWith(
        req(`${installationPath(t.workspaceId, installation.id)}/deliveries/${id}/redeliver`, {
          method: "POST",
          cookie: t.admin.cookie,
        }),
        { PLUGIN_QUEUE: noopQueue },
      );
    const ok = await replay(failed);
    expect(ok.status).toBe(200);
    const body = await json<{
      delivery: { status: string; attempts: number; idempotencyKey: string };
    }>(ok);
    expect(body.delivery).toMatchObject({ status: "pending", attempts: 0 });
    expect((await replay(delivered)).status).toBe(200);
    const notFinished = await replay(pending);
    expect(notFinished.status).toBe(409);
    expect((await json<{ code: string }>(notFinished)).code).toBe("NOT_FINISHED");
    expect((await replay("nope")).status).toBe(404);
    const plugin = stubPlugin(() => Response.json({}));
    at(Date.now() + 1000);
    await deliverDue(workerEnv(plugin.fetcher));
    const sent = plugin.calls.find((c) => (c.delivery as { id: string }).id === failed);
    expect((sent?.event as { id: string } | undefined)?.id).toBe(body.delivery.idempotencyKey);
    expect(await row(failed)).toMatchObject({ status: "delivered", attempts: 1 });
  });

  it("replays all failed deliveries, with an audit entry", async () => {
    const { t, installation } = await installed();
    await Promise.all([1, 2, 3].map(() => seedDelivery(installation, { status: "failed" })));
    await seedDelivery(installation, { status: "delivered" });
    const res = await callWith(
      req(`${installationPath(t.workspaceId, installation.id)}/deliveries/redeliver-failed`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
      { PLUGIN_QUEUE: noopQueue },
    );
    expect(await json(res)).toEqual({ queued: 3 });
    const audit = await env.DB.prepare(
      "select count(*) as n from audit_log_entry where workspace_id = ? and action = 'plugin.replayed'",
    )
      .bind(t.workspaceId)
      .first<{ n: number }>();
    expect(audit?.n).toBe(1);
  });

  it("stays within its budgets (log 3, replay 4)", async () => {
    const { t, installation } = await installed();
    const failed = await seedDelivery(installation, { status: "failed" });
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: (await team()).admin.cookie }), { DB: counter.db });
    const via = (r: Request) => callWith(r, { DB: counter.db, PLUGIN_QUEUE: noopQueue });
    await expectBudget(counter, 3, () =>
      via(
        req(`/api/workspaces/${t.workspaceId}/installations/${installation.id}/deliveries`, {
          cookie: t.admin.cookie,
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      via(
        req(
          `/api/workspaces/${t.workspaceId}/installations/${installation.id}/deliveries/${failed}/redeliver`,
          {
            method: "POST",
            cookie: t.admin.cookie,
          },
        ),
      ),
    );
    await expectBudget(counter, 4, () =>
      via(
        req(
          `/api/workspaces/${t.workspaceId}/installations/${installation.id}/deliveries/redeliver-failed`,
          {
            method: "POST",
            cookie: t.admin.cookie,
          },
        ),
      ),
    );
  });

  it("deletes log entries older than 30 days", async () => {
    const { installation } = await installed();
    const old = await seedDelivery(installation, {
      status: "delivered",
      createdAt: Date.now() - PLUGIN_DELIVERY_RETENTION_MS - 1,
    });
    const recent = await seedDelivery(installation, { status: "delivered", createdAt: Date.now() });
    await runRetention(env);
    expect(await row(old)).toBeNull();
    expect(await row(recent)).not.toBeNull();
  });
});
