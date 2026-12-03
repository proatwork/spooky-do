/**
 * Feature 012 end to end (US1–US4): webhooks as installations of the `webhooks` plugin. A change
 * goes through the outbox, the drain's filtered fan-out, the `ppm-plugins` worker, the plugin
 * (in-process, its API calls answered by the core), its one event-details read, and finally a
 * stub receiver, which checks the signature with the secret shown once at creation.
 *
 * Also: multi-instance installs with a shared robot, the SSRF guard on `url` settings, URLs
 * hidden from Members, regenerated secrets, test events, redelivery, extended retries,
 * auto-disable with the admins' email, enabling, and the creator-left rule.
 */
import { env } from "cloudflare:workers";
import { API_FETCH } from "@ppm/plugin-kit";
import webhooks from "@ppm/plugin-webhooks";
import type { WebhookPayload } from "@ppm/plugin-webhooks/payload";
import { PLUGIN_AUTO_DISABLE_AFTER, PLUGIN_RETRY_DELAYS_S } from "@ppm/shared";
import { afterEach, describe, expect, it } from "vitest";
import { drainOutbox } from "../../src/jobs/outbox-drain";
import { deliverDue } from "../../src/jobs/plugins";
import { setClock } from "../../src/ports/clock";
import { uploadRequest } from "../support/attachments";
import { fakeProvider, saveEmailSetup } from "../support/email";
import { call, callWith, json, ORIGIN, req } from "../support/fixtures";
import { asPlugin, installationPath, pluginsPath, tokenFor } from "../support/plugins";
import { type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const RECEIVER = "https://hooks.example.com/ppm";
const WEBHOOKS = "webhooks";

const queued: unknown[] = [];
const noopQueue = {
  send: async (body: unknown) => {
    queued.push(body);
  },
  sendBatch: async (messages: { body: unknown }[]) => {
    queued.push(...messages.map((m) => m.body));
  },
};
const quiet = (r: Request) => callWith(r, { EVENTS: noopQueue, PLUGIN_QUEUE: noopQueue });

interface Received {
  url: string;
  headers: Record<string, string>;
  body: string;
  payload: WebhookPayload;
}

/** A receiver stub, and the webhooks Worker in-process: API calls go to the core. */
function receiver(answer: () => Response = () => new Response("ok")) {
  const received: Received[] = [];
  const outbound = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url.startsWith(ORIGIN)) return quiet(request);
    const body = await request.text();
    received.push({
      url: request.url,
      headers: Object.fromEntries(request.headers),
      body,
      payload: JSON.parse(body) as WebhookPayload,
    });
    return answer();
  };
  const plugin = {
    fetch: (input: RequestInfo, init?: RequestInit) =>
      webhooks.fetch(new Request(input, init), { [API_FETCH]: outbound }),
  };
  const workerEnv = { ...env, PLUGIN_WEBHOOKS: plugin, PLUGIN_QUEUE: noopQueue } as unknown as Env;
  return { received, workerEnv };
}

let restore: (() => void) | null = null;
function at(ms: number) {
  restore?.();
  restore = setClock({ now: () => ms });
}
afterEach(() => {
  restore?.();
  restore = null;
});

interface ApiWebhook {
  id: string;
  name: string;
  robot: { userId: string; name: string };
  settings: Record<string, unknown>;
  events: string[] | null;
  projectIds: string[] | null;
  status: "active" | "disabled";
  disabledReason: string | null;
  consecutiveFailures: number;
  installedBy: string;
}

async function addWebhook(
  t: Team,
  body: {
    name?: string;
    url?: string;
    events?: string[] | null;
    projectIds?: string[] | null;
  } = {},
  cookie = t.admin.cookie,
): Promise<Response> {
  return quiet(
    req(pluginsPath(t.workspaceId, WEBHOOKS), {
      method: "POST",
      cookie,
      body: {
        name: body.name ?? "CI dashboard",
        settings: { url: body.url ?? RECEIVER },
        ...(body.events !== undefined ? { events: body.events } : {}),
        ...(body.projectIds !== undefined ? { projectIds: body.projectIds } : {}),
      },
    }),
  );
}

async function webhook(
  t: Team,
  body: Parameters<typeof addWebhook>[1] = {},
): Promise<{ installation: ApiWebhook; secret: string }> {
  const res = await addWebhook(t, body);
  if (res.status !== 201) throw new Error(`add failed: ${res.status} ${await res.text()}`);
  const out = await json<{ installation: ApiWebhook; secrets: { secret: string } }>(res);
  return { installation: out.installation, secret: out.secrets.secret };
}

async function project(t: Team, key: string): Promise<string> {
  const res = await quiet(
    req(`/api/workspaces/${t.workspaceId}/projects`, {
      method: "POST",
      cookie: t.admin.cookie,
      body: { name: `Project ${key}`, key },
    }),
  );
  expect(res.status).toBe(201);
  return (await json<{ project: { id: string } }>(res)).project.id;
}

async function task(t: Team, key: string, extra: object = {}) {
  const res = await quiet(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, {
      method: "POST",
      cookie: t.member.cookie,
      body: { title: "Fix login", ...extra },
    }),
  );
  expect(res.status).toBe(201);
  return (await json<{ task: { id: string; ref: string } }>(res)).task;
}

const move = (t: Team, ref: string, columnId: string) =>
  quiet(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/move`, {
      method: "POST",
      cookie: t.member.cookie,
      body: { columnId },
    }),
  );

async function eventsFor(installationId: string): Promise<string[]> {
  const rows = await env.DB.prepare(
    "select event from plugin_delivery where installation_id = ? order by event",
  )
    .bind(installationId)
    .all<{ event: string }>();
  return rows.results.map((r) => r.event);
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(text));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Checks a request's signature the way docs/webhooks.md tells receivers to. */
async function verifies(r: Received, secret: string): Promise<boolean> {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(r.headers["ppm-signature"] ?? "");
  if (!m) return false;
  return (await hmacHex(secret, `${m[1]}.${r.body}`)) === m[2];
}

describe("creating webhooks (US1)", () => {
  it("adds several webhooks sharing one robot member, with the secret shown once", async () => {
    const t = await team();
    const first = await webhook(t, { name: "CI" });
    const second = await webhook(t, { name: "Data warehouse" });
    expect(first.secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(second.secret).not.toBe(first.secret);
    expect(first.installation).toMatchObject({
      name: "CI",
      status: "active",
      events: null,
      projectIds: null,
      settings: { url: RECEIVER, secret: { set: true } },
    });
    expect(second.installation.robot.userId).toBe(first.installation.robot.userId);
    const robots = await env.DB.prepare(
      'select count(*) as n from member m join "user" u on u.id = m.userId where m.organizationId = ? and u.robot = 1',
    )
      .bind(t.workspaceId)
      .first<{ n: number }>();
    expect(robots?.n).toBe(1);
    const stored = await env.DB.prepare("select settings from plugin_installation where id = ?")
      .bind(first.installation.id)
      .first<{ settings: string }>();
    expect(stored?.settings).not.toContain(first.secret);
  });

  it("needs a name, refuses unsafe addresses and a typed secret", async () => {
    const t = await team();
    const nameless = await quiet(
      req(pluginsPath(t.workspaceId, WEBHOOKS), {
        method: "POST",
        cookie: t.admin.cookie,
        body: { settings: { url: RECEIVER } },
      }),
    );
    expect(nameless.status).toBe(422);
    for (const url of [
      "http://hooks.example.com/x",
      "https://127.0.0.1/x",
      "https://169.254.169.254/latest/meta-data",
      "https://user:pw@hooks.example.com/",
      "https://localhost/x",
    ]) {
      const res = await addWebhook(t, { url });
      expect(res.status, url).toBe(422);
      expect((await json<{ code: string }>(res)).code, url).toBe("UNSAFE_URL");
    }
    const typed = await quiet(
      req(pluginsPath(t.workspaceId, WEBHOOKS), {
        method: "POST",
        cookie: t.admin.cookie,
        body: { name: "x", settings: { url: RECEIVER, secret: "mine" } },
      }),
    );
    expect(typed.status).toBe(422);
  });

  it("checks the event and project selections", async () => {
    const t = await team();
    const other = await team();
    const foreign = await project(other, "FRN");
    expect((await addWebhook(t, { events: ["task.completed"] })).status).toBe(422);
    expect((await addWebhook(t, { events: [] })).status).toBe(422);
    expect((await addWebhook(t, { projectIds: [foreign] })).status).toBe(422);
    const mine = await project(t, "MINE");
    expect(
      (await addWebhook(t, { events: ["task.status_changed"], projectIds: [mine] })).status,
    ).toBe(201);
  });

  it("allows up to 20 per workspace", async () => {
    const t = await team();
    for (let i = 0; i < 20; i++) expect((await addWebhook(t, { name: `W${i}` })).status).toBe(201);
    const more = await addWebhook(t, { name: "W20" });
    expect(more.status).toBe(409);
    expect(await json(more)).toMatchObject({ code: "INSTALLATION_LIMIT", details: { max: 20 } });
  });

  it("hides the address from Members and Viewers, who can't change anything", async () => {
    const t = await team();
    const { installation } = await webhook(t);
    for (const who of [t.member, t.viewer]) {
      const list = await json<{ installations: ApiWebhook[] }>(
        await call(req(`/api/workspaces/${t.workspaceId}/plugins`, { cookie: who.cookie })),
      );
      expect(list.installations[0]?.settings).toEqual({
        url: { set: true },
        secret: { set: true },
      });
      const patch = await quiet(
        req(installationPath(t.workspaceId, installation.id), {
          method: "PATCH",
          cookie: who.cookie,
          body: { name: "Mine" },
        }),
      );
      expect(patch.status).toBe(403);
    }
    expect((await addWebhook(t, {}, t.member.cookie)).status).toBe(403);
  });

  it("regenerates the secret once and audits it; renames and refilters", async () => {
    const t = await team();
    const { installation, secret } = await webhook(t);
    const res = await quiet(
      req(`${installationPath(t.workspaceId, installation.id)}/settings/secret/regenerate`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    expect(res.status).toBe(200);
    const body = await json<{ secrets: { secret: string } }>(res);
    expect(body.secrets.secret).toMatch(/^whsec_/);
    expect(body.secrets.secret).not.toBe(secret);
    const notGenerated = await quiet(
      req(`${installationPath(t.workspaceId, installation.id)}/settings/url/regenerate`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    expect(notGenerated.status).toBe(404);
    const patched = await quiet(
      req(installationPath(t.workspaceId, installation.id), {
        method: "PATCH",
        cookie: t.admin.cookie,
        body: { name: "Renamed", events: ["comment.created"] },
      }),
    );
    expect(await json(patched)).toMatchObject({
      installation: { name: "Renamed", events: ["comment.created"] },
    });
    const audit = await env.DB.prepare(
      "select action from audit_log_entry where target_id = ? order by at, rowid",
    )
      .bind(installation.id)
      .all<{ action: string }>();
    expect(audit.results.map((r) => r.action)).toEqual([
      "plugin.installed",
      "plugin.secret_regenerated",
      "plugin.settings_changed",
    ]);
  });

  it("removes the shared robot member only with the last webhook", async () => {
    const t = await team();
    const a = await webhook(t, { name: "A" });
    const b = await webhook(t, { name: "B" });
    const robotMember = () =>
      env.DB.prepare('select count(*) as n from member where "userId" = ? and "organizationId" = ?')
        .bind(a.installation.robot.userId, t.workspaceId)
        .first<{ n: number }>();
    const del = (id: string) =>
      quiet(req(installationPath(t.workspaceId, id), { method: "DELETE", cookie: t.admin.cookie }));
    expect((await del(a.installation.id)).status).toBe(204);
    expect((await robotMember())?.n).toBe(1);
    expect((await del(b.installation.id)).status).toBe(204);
    expect((await robotMember())?.n).toBe(0);
  });

  it("stays within its budgets (add 5, change 5)", async () => {
    const t = await team();
    const projectId = await project(t, "BUD");
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: t.admin.cookie }), { DB: counter.db });
    const via = (r: Request) => callWith(r, { DB: counter.db, PLUGIN_QUEUE: noopQueue });
    let id = "";
    await expectBudget(counter, 5, async () => {
      const res = await via(
        req(`/api/workspaces/${t.workspaceId}/plugins/webhooks`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { name: "B", settings: { url: RECEIVER }, projectIds: [projectId] },
        }),
      );
      id = (await json<{ installation: { id: string } }>(res)).installation.id;
      return res;
    });
    await expectBudget(counter, 5, () =>
      via(
        req(`/api/workspaces/${t.workspaceId}/installations/${id}`, {
          method: "PATCH",
          cookie: t.admin.cookie,
          body: { projectIds: [projectId], settings: { url: `${RECEIVER}/2` } },
        }),
      ),
    );
    const post = (path: string) => via(req(path, { method: "POST", cookie: t.admin.cookie }));
    await expectBudget(counter, 5, () =>
      post(`/api/workspaces/${t.workspaceId}/installations/${id}/disable`),
    );
    await expectBudget(counter, 5, () =>
      post(`/api/workspaces/${t.workspaceId}/installations/${id}/enable`),
    );
    await expectBudget(counter, 5, () =>
      post(`/api/workspaces/${t.workspaceId}/installations/${id}/settings/secret/regenerate`),
    );
    const { workerEnv } = receiver();
    const plugin = (workerEnv as unknown as { PLUGIN_WEBHOOKS: unknown }).PLUGIN_WEBHOOKS;
    await expectBudget(counter, 4, () =>
      callWith(
        req(`/api/workspaces/${t.workspaceId}/installations/${id}/test`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { event: "task.created" },
        }),
        { DB: counter.db, PLUGIN_WEBHOOKS: plugin, PLUGIN_QUEUE: noopQueue },
      ),
    );
    await expectBudget(counter, 5, () =>
      via(
        req(`/api/workspaces/${t.workspaceId}/installations/${id}`, {
          method: "DELETE",
          cookie: t.admin.cookie,
        }),
      ),
    );
  });
});

describe("receivers get signed, readable events (US2)", () => {
  it("sends each webhook only its events and projects, signed, with names, summary and link", async () => {
    const t = await team();
    const other = await team();
    const plat = await project(t, "PLAT");
    const status = await webhook(t, {
      name: "Status",
      events: ["task.status_changed"],
      projectIds: [plat],
    });
    const all = await webhook(t, { name: "Everything" });
    const foreign = await webhook(other, { name: "Foreign" });
    await project(t, "OPS");
    const fix = await task(t, "PLAT");
    const ops = await task(t, "OPS");
    expect((await move(t, fix.ref, "wfc_in_progress")).status).toBe(200);
    expect((await move(t, fix.ref, "wfc_done")).status).toBe(200);
    expect((await move(t, ops.ref, "wfc_done")).status).toBe(200);
    const sub = await task(t, "PLAT", { parent: fix.ref });
    const long = `${"word ".repeat(600)}end`;
    expect(
      (
        await quiet(
          req(`/api/workspaces/${t.workspaceId}/tasks/${fix.ref}/comments`, {
            method: "POST",
            cookie: t.member.cookie,
            body: { body: long },
          }),
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await quiet(
          req(`/api/workspaces/${t.workspaceId}/tasks/${fix.ref}`, {
            method: "PATCH",
            cookie: t.member.cookie,
            body: { priority: "high" },
          }),
        )
      ).status,
    ).toBe(200);

    const { received, workerEnv } = receiver();
    await drainOutbox(workerEnv);
    // `project.created` reaches whole-workspace webhooks only; other projects' events don't.
    expect(await eventsFor(status.installation.id)).toEqual([
      "task.status_changed",
      "task.status_changed",
    ]);
    expect(await eventsFor(all.installation.id)).toEqual([
      "comment.created",
      "project.created",
      "project.created",
      "task.created",
      "task.created",
      "task.created",
      "task.priority_changed",
      "task.status_changed",
      "task.status_changed",
      "task.status_changed",
    ]);
    expect(await eventsFor(foreign.installation.id)).toEqual([]);

    await deliverDue(workerEnv);
    await deliverDue(workerEnv);
    expect(received).toHaveLength(12);
    for (const r of received) {
      expect(r.url).toBe(RECEIVER);
      expect(r.headers["content-type"]).toBe("application/json");
      expect(r.headers["ppm-event"]).toBe(r.payload.event);
      expect(r.headers["ppm-event-id"]).toBe(r.payload.id);
      expect(r.payload.workspace.id).toBe(t.workspaceId);
    }
    // Each request verifies with exactly one webhook's secret: the status webhook got 2.
    const verdicts = await Promise.all(
      received.map(async (r) => [await verifies(r, status.secret), await verifies(r, all.secret)]),
    );
    expect(verdicts.every(([s, a]) => s !== a)).toBe(true);
    expect(verdicts.filter(([s]) => s)).toHaveLength(2);
    const done = received.filter(
      (r) =>
        r.payload.event === "task.status_changed" && r.payload.task?.fromStatus === "In Progress",
    );
    expect(done).toHaveLength(2);

    const toDone = done[0]?.payload;
    expect(toDone).toMatchObject({
      version: 1,
      test: false,
      project: { key: "PLAT", name: "Project PLAT" },
      actor: { id: t.member.id, via: "app" },
      subject: { type: "task", id: fix.id, ref: fix.ref },
      data: { fromColumnId: "wfc_in_progress", columnId: "wfc_done", category: "done" },
      task: {
        ref: fix.ref,
        title: "Fix login",
        status: "Done",
        statusCategory: "done",
        fromStatus: "In Progress",
        fromStatusCategory: "in_progress",
        depth: 1,
      },
      url: `${ORIGIN}/workspace/${t.workspaceId}/t/${fix.ref}`,
    });
    expect(toDone?.actor.name).toBeTruthy();
    expect(toDone?.summary).toBe(
      `${toDone?.actor.name} moved ${fix.ref} “Fix login” from In Progress to Done.`,
    );

    // The first move's event says where that move went, though the task has moved on since.
    const first = received.find(
      (r) =>
        r.payload.event === "task.status_changed" &&
        r.payload.task?.ref === fix.ref &&
        r.payload.task?.fromStatus === "To Do",
    )?.payload;
    expect(first?.task).toMatchObject({
      toStatus: "In Progress",
      toStatusCategory: "in_progress",
      status: "Done",
    });
    expect(first?.summary).toBe(
      `${first?.actor.name} moved ${fix.ref} “Fix login” from To Do to In Progress.`,
    );

    const created = received.find(
      (r) => r.payload.event === "task.created" && r.payload.task?.id === sub.id,
    );
    expect(created?.payload.data).toMatchObject({ parentId: fix.id, depth: 2 });
    expect(created?.payload.task).toMatchObject({ parentId: fix.id, depth: 2 });

    const comment = received.find((r) => r.payload.event === "comment.created")?.payload.comment;
    expect(comment?.truncated).toBe(true);
    expect(Array.from(comment?.body ?? "")).toHaveLength(2000);

    const priority = received.find((r) => r.payload.event === "task.priority_changed")?.payload;
    expect(priority?.data).toMatchObject({ priority: "high" });
    expect(priority?.task).toMatchObject({
      priority: "high",
      fromPriority: priority?.data.fromPriority,
    });

    const projectCreated = received.find(
      (r) => r.payload.event === "project.created" && r.payload.project?.key === "PLAT",
    )?.payload;
    expect(projectCreated?.url).toBe(`${ORIGIN}/workspace/${t.workspaceId}/p/PLAT`);
    expect(projectCreated?.summary).toContain("created the project PLAT “Project PLAT”.");

    const rows = await env.DB.prepare(
      "select status, last_answer from plugin_delivery where installation_id = ?",
    )
      .bind(status.installation.id)
      .all<{ status: string; last_answer: string }>();
    expect(rows.results.every((r) => r.status === "delivered")).toBe(true);
    expect(rows.results[0]?.last_answer).toContain("The receiver answered 200.");
  });

  it("refuses event details for events the installation wasn't sent, and narrows by scope", async () => {
    const t = await team();
    const a = await webhook(t, { name: "A", events: ["task.created"] });
    const b = await webhook(t, { name: "B", events: ["comment.created"] });
    await project(t, "DET");
    const made = await task(t, "DET");
    const { workerEnv } = receiver();
    await drainOutbox(workerEnv);
    const row = await env.DB.prepare(
      "select idempotency_key from plugin_delivery where installation_id = ?",
    )
      .bind(a.installation.id)
      .first<{ idempotency_key: string }>();
    const eventId = row?.idempotency_key ?? "";
    const path = `/api/plugin/events/${encodeURIComponent(eventId)}`;
    const tokenA = await tokenFor(a.installation.id, { pluginId: WEBHOOKS });
    const ok = await quiet(asPlugin(tokenA, path));
    expect(ok.status).toBe(200);
    expect(await json(ok)).toMatchObject({
      event: { id: eventId, name: "task.created" },
      task: { id: made.id, ref: made.ref },
      project: { key: "DET" },
    });
    // B was never sent it.
    const tokenB = await tokenFor(b.installation.id, { pluginId: WEBHOOKS });
    expect((await quiet(asPlugin(tokenB, path))).status).toBe(404);
    // Without tasks:read the task is null.
    await env.DB.prepare("update plugin_installation set scopes = ? where id = ?")
      .bind(JSON.stringify(["events:read"]), a.installation.id)
      .run();
    const narrow = await json<{ task: unknown; project: unknown; summary: string }>(
      await quiet(asPlugin(tokenA, path)),
    );
    expect(narrow.task).toBeNull();
    expect(narrow.project).toBeNull();
    expect(narrow.summary).toContain("created a task.");
    // The link doesn't give the task away either.
    expect((narrow as unknown as { url: string }).url).toBe(`${ORIGIN}/workspace/${t.workspaceId}`);
    // Without events:read, refused.
    await env.DB.prepare("update plugin_installation set scopes = ? where id = ?")
      .bind(JSON.stringify(["tasks:read"]), a.installation.id)
      .run();
    expect((await quiet(asPlugin(tokenA, path))).status).toBe(403);
  });

  it("reads event details within the plugin's query budget", async () => {
    const t = await team();
    const w = await webhook(t, { events: ["comment.created"] });
    await project(t, "QB");
    const made = await task(t, "QB");
    await quiet(
      req(`/api/workspaces/${t.workspaceId}/tasks/${made.ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: "Hello" },
      }),
    );
    await drainOutbox(receiver().workerEnv);
    const row = await env.DB.prepare(
      "select idempotency_key from plugin_delivery where installation_id = ?",
    )
      .bind(w.installation.id)
      .first<{ idempotency_key: string }>();
    const token = await tokenFor(w.installation.id, { pluginId: WEBHOOKS });
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: t.admin.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, async () => {
      const res = await callWith(
        asPlugin(token, `/api/plugin/events/${encodeURIComponent(row?.idempotency_key ?? "")}`),
        { DB: counter.db },
      );
      expect(await json(res)).toMatchObject({ comment: { body: "Hello" } });
      return res;
    });
  });
});

describe("test events and redelivery (US4)", () => {
  it("sends a test event at once, logs it as a test, and never counts it toward auto-disable", async () => {
    const t = await team();
    const { installation, secret } = await webhook(t, { events: ["task.status_changed"] });
    let status = 200;
    const { received, workerEnv } = receiver(() => new Response("nope", { status }));
    const send = (event: string) =>
      callWith(
        req(`${installationPath(t.workspaceId, installation.id)}/test`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { event },
        }),
        {
          PLUGIN_WEBHOOKS: (workerEnv as unknown as { PLUGIN_WEBHOOKS: unknown }).PLUGIN_WEBHOOKS,
          PLUGIN_QUEUE: noopQueue,
        },
      );
    expect((await send("comment.created")).status).toBe(422);
    const ok = await json<{ delivery: { status: string; test: boolean; lastAnswer: string } }>(
      await send("task.status_changed"),
    );
    expect(ok.delivery).toMatchObject({ status: "delivered", test: true });
    expect(ok.delivery.lastAnswer).toContain("The receiver answered 200.");
    expect(received[0]?.payload).toMatchObject({ test: true, summary: "This is a test event." });
    expect(received[0]?.headers["ppm-test"]).toBe("1");
    expect(await verifies(received[0] as Received, secret)).toBe(true);

    status = 500;
    for (let i = 0; i < PLUGIN_AUTO_DISABLE_AFTER + 1; i++) {
      const failed = await json<{ delivery: { status: string; lastAnswer: string } }>(
        await send("task.status_changed"),
      );
      expect(failed.delivery.status).toBe("failed");
      expect(failed.delivery.lastAnswer).toContain("The receiver answered 500: nope");
    }
    const after = await env.DB.prepare(
      "select disabled_at, consecutive_failures from plugin_installation where id = ?",
    )
      .bind(installation.id)
      .first<{ disabled_at: number | null; consecutive_failures: number }>();
    expect(after).toEqual({ disabled_at: null, consecutive_failures: 0 });
    const log = await json<{ items: { test: boolean; status: string }[] }>(
      await call(
        req(`${installationPath(t.workspaceId, installation.id)}/deliveries`, {
          cookie: t.admin.cookie,
        }),
      ),
    );
    expect(log.items).toHaveLength(PLUGIN_AUTO_DISABLE_AFTER + 2);
    expect(log.items.every((i) => i.test)).toBe(true);
  });
});

describe("failures: extended retries and auto-disable (US3)", () => {
  /** Far ahead of real time, so the real Queue consumer never finds these rows due. */
  const BASE = Date.parse("2099-03-01T00:00:00Z");

  it("retries over about 24 hours, then disables after 5 failed deliveries and emails the admins", async () => {
    const t = await team();
    await saveEmailSetup(t.admin.id);
    const email = fakeProvider();
    const { installation } = await webhook(t, { name: "Flaky", events: ["task.created"] });
    await project(t, "RTY");
    for (let i = 0; i < PLUGIN_AUTO_DISABLE_AFTER + 1; i++) await task(t, "RTY");
    const { received, workerEnv } = receiver(() => new Response("down", { status: 503 }));
    await drainOutbox(workerEnv);

    let now = BASE;
    at(now);
    await env.DB.prepare("update plugin_delivery set next_attempt_at = ? where installation_id = ?")
      .bind(now, installation.id)
      .run();
    // Eight attempts each: 1, 5, 15, 40 minutes, then 2, 6 and 15 hours apart.
    for (let attempt = 1; attempt <= 8; attempt++) {
      await deliverDue(workerEnv);
      await deliverDue(workerEnv);
      now += (PLUGIN_RETRY_DELAYS_S[attempt - 1] ?? 0) * 1000;
      at(now);
    }
    const rows = await env.DB.prepare(
      "select status, attempts, last_answer from plugin_delivery where installation_id = ?",
    )
      .bind(installation.id)
      .all<{ status: string; attempts: number; last_answer: string }>();
    expect(rows.results.filter((r) => r.attempts === 8)).toHaveLength(
      PLUGIN_AUTO_DISABLE_AFTER + 1,
    );
    expect(rows.results.every((r) => r.status === "failed")).toBe(true);
    // Earlier tests' waiting deliveries go out too: count this workspace's only.
    const ours = received.filter((r) => r.payload.workspace.id === t.workspaceId);
    expect(ours.length).toBe((PLUGIN_AUTO_DISABLE_AFTER + 1) * 8);
    const ids = new Set(ours.map((r) => r.payload.id));
    expect(ids.size).toBe(PLUGIN_AUTO_DISABLE_AFTER + 1);
    // Every attempt carries the same event ID; the plugin signs each one afresh (its own clock).
    const attempts = ours.filter((r) => r.payload.id === ours[0]?.payload.id);
    expect(attempts).toHaveLength(8);
    expect(new Set(attempts.map((r) => r.headers["ppm-event-id"]))).toEqual(
      new Set([ours[0]?.payload.id]),
    );

    const after = await json<{ installations: ApiWebhook[] }>(
      await call(req(`/api/workspaces/${t.workspaceId}/plugins`, { cookie: t.admin.cookie })),
    );
    expect(after.installations[0]).toMatchObject({
      status: "disabled",
      disabledReason: "failures",
    });
    expect(email.sent.map((m) => [m.to, m.subject])).toEqual([
      [t.admin.email, expect.stringMatching(/^The webhook Flaky in .+ was turned off$/)],
    ]);
    expect(email.sent[0]?.text).toContain(`/settings/workspace/${t.workspaceId}/plugins`);

    // While disabled, nothing new is recorded.
    await task(t, "RTY");
    await drainOutbox(workerEnv);
    expect(await eventsFor(installation.id)).toHaveLength(PLUGIN_AUTO_DISABLE_AFTER + 1);

    const enabled = await quiet(
      req(`${installationPath(t.workspaceId, installation.id)}/enable`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    expect(await json(enabled)).toMatchObject({
      installation: { status: "active", consecutiveFailures: 0, disabledReason: null },
    });
    await task(t, "RTY");
    await drainOutbox(workerEnv);
    expect(await eventsFor(installation.id)).toHaveLength(PLUGIN_AUTO_DISABLE_AFTER + 2);
  });

  it("fails waiting deliveries when an admin turns a webhook off", async () => {
    const t = await team();
    const { installation } = await webhook(t, { events: ["task.created"] });
    await project(t, "OFF");
    await task(t, "OFF");
    await drainOutbox(receiver().workerEnv);
    const res = await quiet(
      req(`${installationPath(t.workspaceId, installation.id)}/disable`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    expect(await json(res)).toMatchObject({
      installation: { status: "disabled", disabledReason: "admin" },
    });
    const row = await env.DB.prepare(
      "select status, last_answer from plugin_delivery where installation_id = ?",
    )
      .bind(installation.id)
      .first();
    expect(row).toEqual({ status: "failed", last_answer: "Disabled" });
  });

  it("turns off what a member created when they leave, and an admin who turns it on takes it over", async () => {
    const t = await team();
    // A second admin creates it, then leaves.
    await env.DB.prepare('update member set role = ? where "userId" = ? and "organizationId" = ?')
      .bind("admin", t.member.id, t.workspaceId)
      .run();
    const res = await addWebhook(t, { name: "Theirs" }, t.member.cookie);
    expect(res.status).toBe(201);
    const { installation } = await json<{ installation: ApiWebhook }>(res);
    const left = await quiet(
      req(`/api/workspaces/${t.workspaceId}/members/${t.member.id}`, {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect(left.status).toBe(204);
    const list = await json<{ installations: ApiWebhook[] }>(
      await call(req(`/api/workspaces/${t.workspaceId}/plugins`, { cookie: t.admin.cookie })),
    );
    expect(list.installations[0]).toMatchObject({
      status: "disabled",
      disabledReason: "creator_left",
    });
    const enabled = await json<{ installation: ApiWebhook }>(
      await quiet(
        req(`${installationPath(t.workspaceId, installation.id)}/enable`, {
          method: "POST",
          cookie: t.admin.cookie,
        }),
      ),
    );
    expect(enabled.installation).toMatchObject({ status: "active", installedBy: t.admin.id });
  });

  it("hands over a webhook that was already off when its creator left", async () => {
    const t = await team();
    await env.DB.prepare('update member set role = ? where "userId" = ? and "organizationId" = ?')
      .bind("admin", t.member.id, t.workspaceId)
      .run();
    const res = await addWebhook(t, { name: "Off already" }, t.member.cookie);
    const { installation } = await json<{ installation: ApiWebhook }>(res);
    const path = installationPath(t.workspaceId, installation.id);
    await quiet(req(`${path}/disable`, { method: "POST", cookie: t.admin.cookie }));
    await quiet(
      req(`/api/workspaces/${t.workspaceId}/members/${t.member.id}`, {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    const enabled = await json<{ installation: ApiWebhook }>(
      await quiet(req(`${path}/enable`, { method: "POST", cookie: t.admin.cookie })),
    );
    expect(enabled.installation).toMatchObject({ status: "active", installedBy: t.admin.id });
  });
});

describe("File attached (feature 008 User Story 7, FR-020, FR-030)", () => {
  it("sends the file's name, size and type and the task link, never a file or Dropbox address", async () => {
    const t = await team();
    const w = await webhook(t, { events: ["attachment.added", "attachment.removed"] });
    await project(t, "FIL");
    const made = await task(t, "FIL");
    const upload = await quiet(
      uploadRequest(t.workspaceId, made.ref, t.member.cookie, "%PDF-1.7", {
        name: "contract.pdf",
        type: "application/pdf",
      }),
    );
    const file = (await json<{ attachment: { id: string } }>(upload)).attachment;
    const link = "https://www.dropbox.com/scl/fi/abc123/Brand.pdf?rlkey=xyz";
    await quiet(
      req(`/api/workspaces/${t.workspaceId}/tasks/${made.ref}/attachments/links`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { url: link },
      }),
    );
    await quiet(
      req(`/api/workspaces/${t.workspaceId}/attachments/${file.id}`, {
        method: "DELETE",
        cookie: t.member.cookie,
      }),
    );
    const { received, workerEnv } = receiver();
    await drainOutbox(workerEnv);
    expect(await eventsFor(w.installation.id)).toEqual([
      "attachment.added",
      "attachment.added",
      "attachment.removed",
    ]);
    await deliverDue(workerEnv);
    await deliverDue(workerEnv);
    expect(received).toHaveLength(3);
    for (const r of received) {
      expect(r.body).not.toContain("dropbox.com");
      expect(r.body).not.toContain("/content");
      expect(await verifies(r, w.secret)).toBe(true);
    }
    const added = received.find(
      (r) => r.payload.event === "attachment.added" && r.payload.attachment?.kind === "file",
    );
    expect(added?.payload).toMatchObject({
      data: { taskId: made.id, attachmentId: file.id, commentId: null },
      attachment: { id: file.id, name: "contract.pdf", size: 8, type: "application/pdf" },
      url: `${ORIGIN}/workspace/${t.workspaceId}/t/${made.ref}`,
    });
    expect(added?.payload.summary).toContain("attached contract.pdf");
    const dropbox = received.find((r) => r.payload.attachment?.kind === "dropbox");
    expect(dropbox?.payload.attachment).toMatchObject({ name: "Brand.pdf", size: null });
    const removed = received.find((r) => r.payload.event === "attachment.removed");
    expect(removed?.payload.summary).toContain("removed contract.pdf");

    // Without tasks:read, neither the file nor its name is shown (review finding).
    await env.DB.prepare("update plugin_installation set scopes = ? where id = ?")
      .bind(JSON.stringify(["events:read"]), w.installation.id)
      .run();
    const token = await tokenFor(w.installation.id, { pluginId: WEBHOOKS });
    const narrow = await json<{ attachment: unknown; summary: string }>(
      await quiet(
        asPlugin(token, `/api/plugin/events/${encodeURIComponent(added?.payload.id ?? "")}`),
      ),
    );
    expect(narrow.attachment).toBeNull();
    expect(narrow.summary).not.toContain("contract.pdf");
  });
});
