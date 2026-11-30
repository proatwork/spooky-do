/**
 * Feature 011 US2 and US4 end to end (FR-006, FR-011, FR-015; SC-002): recorded changes become
 * catalog events for the subscribed installations of their own workspace only; the sample
 * plugin receives them and writes to its storage through the API with its token; scheduled runs
 * happen once per installation and minute.
 *
 * The sample plugin runs in-process here, with its API calls routed to the core, because a
 * plugin Worker in the test runtime can't reach the core by URL. The real service binding's
 * transport is checked separately. Every request uses no-op queues, so nothing drains behind the
 * test's back.
 */
import { env } from "cloudflare:workers";
import { API_FETCH } from "@ppm/plugin-kit";
import sample from "@ppm/plugin-sample";
import { afterEach, describe, expect, it } from "vitest";
import { drainOutbox } from "../../src/jobs/outbox-drain";
import { deliverDue, pluginCron, runScheduled } from "../../src/jobs/plugins";
import { setClock } from "../../src/ports/clock";
import { callWith, json, req } from "../support/fixtures";
import { type ApiInstallation, installSample } from "../support/plugins";
import { type Team, team } from "../support/projects";

const sent: unknown[] = [];
const noopQueue = {
  send: async (body: unknown) => {
    sent.push(body);
  },
  sendBatch: async (messages: { body: unknown }[]) => {
    sent.push(...messages.map((m) => m.body));
  },
};
const quiet = (r: Request) => callWith(r, { EVENTS: noopQueue, PLUGIN_QUEUE: noopQueue });

/** The sample plugin's Worker, its API calls answered by the core. */
const inProcessSample = {
  fetch: (input: RequestInfo, init?: RequestInit) =>
    sample.fetch(new Request(input, init), {
      [API_FETCH]: (i: string | URL | Request, n?: RequestInit) => quiet(new Request(i, n)),
    }),
};
const workerEnv = {
  ...env,
  PLUGIN_SAMPLE: inProcessSample,
  PLUGIN_QUEUE: noopQueue,
} as unknown as Env;

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

async function project(t: Team, key: string) {
  const res = await quiet(
    req(`/api/workspaces/${t.workspaceId}/projects`, {
      method: "POST",
      cookie: t.admin.cookie,
      body: { name: key, key },
    }),
  );
  expect(res.status).toBe(201);
}

async function task(t: Team, key: string): Promise<{ id: string; ref: string }> {
  const res = await quiet(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, {
      method: "POST",
      cookie: t.member.cookie,
      body: { title: "Ship it" },
    }),
  );
  expect(res.status).toBe(201);
  return (await json<{ task: { id: string; ref: string } }>(res)).task;
}

async function deliveriesOf(installation: ApiInstallation) {
  const rows = await env.DB.prepare(
    "select event, idempotency_key, sequence, status, attempts, change_event_id, subject_id from plugin_delivery where installation_id = ? order by event",
  )
    .bind(installation.id)
    .all<{
      event: string;
      idempotency_key: string;
      sequence: number;
      status: string;
      attempts: number;
      change_event_id: string;
      subject_id: string;
    }>();
  return rows.results;
}

async function storageOf(installation: ApiInstallation) {
  const rows = await env.DB.prepare(
    "select key, value from plugin_storage where installation_id = ? order by key",
  )
    .bind(installation.id)
    .all<{ key: string; value: string }>();
  return Object.fromEntries(rows.results.map((r) => [r.key, r.value]));
}

describe("plugins hear about changes (US2)", () => {
  it("reaches the sample plugin's Worker through its service binding", async () => {
    const res = await env.PLUGIN_SAMPLE.fetch("https://plugin/nowhere", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("delivers subscribed events of its own workspace, and the plugin acts with its token", async () => {
    const a = await team();
    const b = await team();
    const inA = await installSample(a);
    const inB = await installSample(b);
    await project(a, "PLG");
    const t = await task(a, "PLG");
    const moved = await quiet(
      req(`/api/workspaces/${a.workspaceId}/tasks/${t.ref}/move`, {
        method: "POST",
        cookie: a.member.cookie,
        body: { columnId: "wfc_done" },
      }),
    );
    expect(moved.status).toBe(200);
    const commented = await quiet(
      req(`/api/workspaces/${a.workspaceId}/tasks/${t.ref}/comments`, {
        method: "POST",
        cookie: a.member.cookie,
        body: { body: "Done!" },
      }),
    );
    expect(commented.status).toBe(201);

    sent.length = 0;
    await drainOutbox(workerEnv);
    expect(sent).toContainEqual({ kind: "deliver" });
    const rows = await deliveriesOf(inA);
    // Only what the sample subscribes to: no task.created, task.moved or task.status_changed.
    expect(rows.map((r) => r.event)).toEqual(["comment.created", "task.completed"]);
    expect(await deliveriesOf(inB)).toEqual([]);
    const completed = rows.find((r) => r.event === "task.completed");
    const change = await env.DB.prepare("select sequence from change_event where id = ?")
      .bind(completed?.change_event_id)
      .first<{ sequence: number }>();
    expect(completed).toMatchObject({
      idempotency_key: `${completed?.change_event_id}:task.completed`,
      sequence: change?.sequence,
      subject_id: t.id,
      status: "pending",
    });

    const sentEvent = await env.DB.prepare(
      "select payload from plugin_delivery where installation_id = ? and event = 'task.completed'",
    )
      .bind(inA.id)
      .first<{ payload: string }>();
    // The envelope names the task as the API takes it (its number) and who acted.
    expect(JSON.parse(sentEvent?.payload ?? "{}")).toMatchObject({
      name: "task.completed",
      workspaceId: a.workspaceId,
      subject: { type: "task", id: t.id, ref: t.ref },
      actor: { userId: a.member.id, via: "app" },
      data: { taskId: t.id, columnId: "wfc_done", category: "done" },
    });

    await deliverDue(workerEnv);
    expect((await deliveriesOf(inA)).map((r) => [r.event, r.status, r.attempts])).toEqual([
      ["comment.created", "delivered", 1],
      ["task.completed", "delivered", 1],
    ]);
    expect(await storageOf(inA)).toEqual({
      "count:comment.created": "1",
      "count:task.completed": "1",
    });
    expect(await storageOf(inB)).toEqual({});

    // A second drain of the same changes adds nothing (idempotency keys).
    await env.DB.prepare(
      "update change_event set delivered_at = null, claim_id = null where id = ?",
    )
      .bind(completed?.change_event_id)
      .run();
    await drainOutbox(workerEnv);
    expect(await deliveriesOf(inA)).toHaveLength(2);
  });

  it("raises task.reopened, not task.completed, when a done task moves back", async () => {
    const t = await team();
    const installation = await installSample(t);
    await project(t, "RPN");
    const created = await task(t, "RPN");
    for (const columnId of ["wfc_done", "wfc_todo"]) {
      const res = await quiet(
        req(`/api/workspaces/${t.workspaceId}/tasks/${created.ref}/move`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { columnId },
        }),
      );
      expect(res.status).toBe(200);
    }
    await drainOutbox(workerEnv);
    // The sample hears task.completed once; task.reopened isn't in its manifest.
    expect((await deliveriesOf(installation)).map((r) => r.event)).toEqual(["task.completed"]);
  });
});

describe("scheduled runs (US4)", () => {
  it("runs each installation once at a matching minute, with its token", async () => {
    const a = await team();
    const b = await team();
    const inA = await installSample(a);
    await installSample(b);
    const sixUtc = Date.parse("2099-03-04T06:00:00Z");
    restore = setClock({ now: () => sixUtc });
    sent.length = 0;
    await pluginCron(workerEnv, sixUtc);
    const runs = sent.filter(
      (m): m is { kind: "run"; runId: string } => (m as { kind: string }).kind === "run",
    );
    expect(runs.length).toBeGreaterThanOrEqual(2);
    // The cron firing twice in the same minute runs nothing twice.
    sent.length = 0;
    await pluginCron(workerEnv, sixUtc + 30_000);
    expect(sent.filter((m) => (m as { kind: string }).kind === "run")).toEqual([]);
    // Not at 06:01.
    await pluginCron(workerEnv, sixUtc + 60_000);
    expect(sent.filter((m) => (m as { kind: string }).kind === "run")).toEqual([]);

    const mine = await env.DB.prepare(
      "select id from plugin_run where installation_id = ? and status = 'pending'",
    )
      .bind(inA.id)
      .first<{ id: string }>();
    expect(mine).not.toBeNull();
    expect(await runScheduled(workerEnv, mine?.id as string)).toBe(true);
    expect(await storageOf(inA)).toMatchObject({ "summary:2099-03-04": expect.any(String) });
    const run = await env.DB.prepare("select status, cron from plugin_run where id = ?")
      .bind(mine?.id)
      .first();
    expect(run).toEqual({ status: "done", cron: "0 6 * * *" });
    // A finished run doesn't run again.
    expect(await runScheduled(workerEnv, mine?.id as string)).toBe(false);
  });
  it("marks runs failed when they can't be queued, so none stays pending", async () => {
    const t = await team();
    const installation = await installSample(t);
    const sixUtc = Date.parse("2099-05-06T06:00:00Z");
    restore = setClock({ now: () => sixUtc });
    const broken = {
      ...workerEnv,
      PLUGIN_QUEUE: {
        send: async () => {},
        sendBatch: async () => {
          throw new Error("queue down");
        },
      },
    } as unknown as Env;
    await pluginCron(broken, sixUtc);
    const run = await env.DB.prepare("select status from plugin_run where installation_id = ?")
      .bind(installation.id)
      .first<{ status: string }>();
    expect(run?.status).toBe("failed");
  });
});
