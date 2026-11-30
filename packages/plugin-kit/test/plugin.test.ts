import { describe, expect, it, vi } from "vitest";
import { sampleEvent } from "../src/harness";
import {
  API_FETCH,
  createPlugin,
  type EventContext,
  type EventsRequest,
  PLUGIN_PATHS,
  type PluginHandlers,
  type ScheduledContext,
  type ScheduledRequest,
} from "../src/index";

const ORIGIN = "https://plugin.test";
const api = { baseUrl: "https://ppm.test", token: "tok" };
const installation = { id: "inst1", workspaceId: "w1", robotUserId: "robot1" };
const MESSAGE_MAX = 200;

const eventsBody: EventsRequest = {
  delivery: { id: "d1", attempt: 2 },
  installation,
  event: sampleEvent("task.completed"),
  settings: { greeting: "hi", enabled: true },
  api,
};
const scheduledBody: ScheduledRequest = {
  run: { id: "r1", cron: "0 6 * * *", scheduledTime: 1_700_000_000_000 },
  installation,
  settings: {},
  api,
};

function post(path: string, body: unknown, method = "POST") {
  return new Request(ORIGIN + path, {
    method,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** A plugin whose two handlers are spies. */
function spied(overrides: Partial<PluginHandlers> = {}) {
  const onEvent = vi.fn<(ctx: EventContext) => void | Promise<void>>();
  const onScheduled = vi.fn<(ctx: ScheduledContext) => void | Promise<void>>();
  const plugin = createPlugin({ onEvent, onScheduled, ...overrides });
  return { plugin, onEvent, onScheduled };
}

describe("createPlugin", () => {
  it("passes a valid event to onEvent and acknowledges it", async () => {
    const { plugin, onEvent } = spied();
    const res = await plugin.fetch(post(PLUGIN_PATHS.events, eventsBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const ctx = onEvent.mock.calls[0]?.[0];
    expect(ctx?.event).toEqual(eventsBody.event);
    expect(ctx?.delivery).toEqual({ id: "d1", attempt: 2 });
    expect(ctx?.installation).toEqual(installation);
    expect(ctx?.settings).toEqual({ greeting: "hi", enabled: true });
    expect(typeof ctx?.api.get).toBe("function");
  });

  it("puts a returned note in the answer, cut to 200 characters (012)", async () => {
    const { plugin } = spied({
      onEvent: () => ({ note: `Receiver answered 200. ${"x".repeat(300)}` }),
    });
    const res = await plugin.fetch(post(PLUGIN_PATHS.events, eventsBody));
    const body = (await res.json()) as { ok: boolean; note: string };
    expect(body.ok).toBe(true);
    expect(body.note.startsWith("Receiver answered 200.")).toBe(true);
    expect(body.note).toHaveLength(200);
  });

  it("passes a valid run to onScheduled", async () => {
    const { plugin, onScheduled, onEvent } = spied();
    const res = await plugin.fetch(post(PLUGIN_PATHS.scheduled, scheduledBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const ctx = onScheduled.mock.calls[0]?.[0];
    expect(ctx?.run).toEqual(scheduledBody.run);
    expect(ctx?.installation).toEqual(installation);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it.each([
    ["events", PLUGIN_PATHS.events, eventsBody],
    ["scheduled", PLUGIN_PATHS.scheduled, scheduledBody],
  ])("ignores fields the core adds later (%s)", async (_label, path, body) => {
    const { plugin } = spied();
    const res = await plugin.fetch(post(path, { ...body, future: { x: 1 } }));
    expect(res.status).toBe(200);
  });

  it.each([
    ["events", PLUGIN_PATHS.events, "not JSON", "{nope", /isn't JSON/],
    [
      "events",
      PLUGIN_PATHS.events,
      "missing the event",
      { ...eventsBody, event: undefined },
      /event/,
    ],
    [
      "events",
      PLUGIN_PATHS.events,
      "a bad attempt",
      { ...eventsBody, delivery: { id: "d1", attempt: 0 } },
      /delivery\.attempt/,
    ],
    [
      "events",
      PLUGIN_PATHS.events,
      "a non-string setting",
      { ...eventsBody, settings: { n: 3 } },
      /settings/,
    ],
    ["scheduled", PLUGIN_PATHS.scheduled, "not JSON", "{nope", /isn't JSON/],
    ["scheduled", PLUGIN_PATHS.scheduled, "an empty run", { ...scheduledBody, run: {} }, /run\./],
  ])("answers 400 on /%s to a body that's %s", async (_kind, path, _label, body, message) => {
    const { plugin, onEvent, onScheduled } = spied();
    const res = await plugin.fetch(post(path, body));
    expect(res.status).toBe(400);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toMatch(message);
    expect(onEvent).not.toHaveBeenCalled();
    expect(onScheduled).not.toHaveBeenCalled();
  });

  it("answers 500 with the message cut to 200 characters when onEvent throws", async () => {
    const { plugin } = spied({
      onEvent: () => {
        throw new Error("x".repeat(1000));
      },
    });
    const res = await plugin.fetch(post(PLUGIN_PATHS.events, eventsBody));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "x".repeat(MESSAGE_MAX) });
  });

  it("answers 500 when onScheduled rejects with a non-Error", async () => {
    const { plugin } = spied({ onScheduled: () => Promise.reject("boom") });
    const res = await plugin.fetch(post(PLUGIN_PATHS.scheduled, scheduledBody));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "boom" });
  });

  it("answers 500 with a fallback message when the error has none", async () => {
    const { plugin } = spied({
      onEvent: () => {
        throw new Error("");
      },
    });
    const res = await plugin.fetch(post(PLUGIN_PATHS.events, eventsBody));
    expect(await res.json()).toEqual({ ok: false, error: "The plugin failed." });
  });

  it.each([
    ["an unknown path", () => post("/other", eventsBody)],
    ["GET /events", () => new Request(`${ORIGIN}${PLUGIN_PATHS.events}`)],
    ["PUT /events", () => post(PLUGIN_PATHS.events, eventsBody, "PUT")],
    ["GET /scheduled", () => new Request(`${ORIGIN}${PLUGIN_PATHS.scheduled}`)],
  ])("answers 404 to %s", async (_label, request) => {
    const { plugin, onEvent } = spied();
    const res = await plugin.fetch(request());
    expect(res.status).toBe(404);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("answers 404 to /scheduled without onScheduled", async () => {
    const plugin = createPlugin({ onEvent: vi.fn() });
    const res = await plugin.fetch(post(PLUGIN_PATHS.scheduled, scheduledBody));
    expect(res.status).toBe(404);
  });
});

describe("fetch injection", () => {
  function calling() {
    return createPlugin({
      async onEvent({ api: client, fetch }) {
        await client.get("/thing");
        await fetch("https://hooks.example.com/x");
      },
      async onScheduled({ api: client }) {
        await client.get("/run");
      },
    });
  }

  it("uses env[API_FETCH] for the API client (with the call's token) and ctx.fetch", async () => {
    const injected = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      Response.json({ ok: 1 }),
    );
    const res = await calling().fetch(post(PLUGIN_PATHS.events, eventsBody), {
      [API_FETCH]: injected,
    });
    expect(res.status).toBe(200);
    expect(injected.mock.calls.map((c) => String(c[0]))).toEqual([
      "https://ppm.test/api/thing",
      "https://hooks.example.com/x",
    ]);
    expect(injected.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "Bearer tok" });
  });

  it("uses env[API_FETCH] for scheduled runs too", async () => {
    const injected = vi.fn(async () => Response.json({}));
    await calling().fetch(post(PLUGIN_PATHS.scheduled, scheduledBody), { [API_FETCH]: injected });
    expect(injected).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no env", undefined],
    ["an env without the key", { OTHER: 1 }],
    ["a non-function under the key", { [API_FETCH]: "nope" }],
  ])("falls back to the runtime fetch with %s", async (_label, env) => {
    const runtime = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
    try {
      const res = await calling().fetch(post(PLUGIN_PATHS.scheduled, scheduledBody), env);
      expect(res.status).toBe(200);
      expect(runtime).toHaveBeenCalledTimes(1);
    } finally {
      runtime.mockRestore();
    }
  });
});
