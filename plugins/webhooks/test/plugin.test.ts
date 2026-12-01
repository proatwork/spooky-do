import { deliver, type FakeApi, fakeApi, sampleEvent } from "@ppm/plugin-kit/harness";
import type { EventDetails } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { cutText, fallbackSummary, signature, TEST_SUMMARY } from "../src/build";
import plugin from "../src/index";
import manifest from "../src/manifest";
import { examplePayload, type WebhookPayload, webhookPayloadSchema } from "../src/payload";

const RECEIVER = "https://hooks.example.com/ppm";
const SECRET = "whsec_test-secret";
const settings = { url: RECEIVER, secret: SECRET };

function details(
  event: { id: string; name: string },
  extra: Partial<EventDetails> = {},
): EventDetails {
  return {
    event: { id: event.id, name: event.name },
    actor: { id: "u1", name: "Bo", via: "app" },
    project: { id: "p1", key: "PLAT", name: "Platform" },
    task: {
      id: "t1",
      ref: "PLAT-7",
      title: "Fix login",
      columnId: "c2",
      status: "Done",
      statusCategory: "done",
      toStatus: "Done",
      toStatusCategory: "done",
      fromColumnId: "c1",
      fromStatus: "In progress",
      fromStatusCategory: "in_progress",
      priority: "high",
      fromPriority: null,
      parentId: null,
      depth: 1,
      archived: false,
    },
    comment: null,
    attachment: null,
    summary: "Bo moved PLAT-7 “Fix login” from In progress to Done.",
    url: "https://ppm.test/workspace/w1/t/PLAT-7",
    ...extra,
  };
}

/** A fake API whose details read answers, and a receiver that answers `status`. */
function setUp(
  event: { id: string; name: string },
  opts: { status?: number; details?: unknown } = {},
) {
  const api = fakeApi();
  api.respond(
    "GET",
    `/plugin/events/${encodeURIComponent(event.id)}`,
    opts.details ?? details(event),
  );
  api.respond("POST", RECEIVER, () => new Response("ok", { status: opts.status ?? 200 }));
  return api;
}

function sent(api: FakeApi) {
  const call = api.calls.find((c) => c.path === RECEIVER);
  if (!call) throw new Error("nothing was sent");
  return { payload: call.body as WebhookPayload, headers: call.headers };
}

describe("manifest", () => {
  it("subscribes to the seven v1 events, with extended retries and up to 20 webhooks", () => {
    expect(manifest.events.map((e) => e.name)).toEqual([
      "project.created",
      "task.created",
      "comment.created",
      "task.priority_changed",
      "task.status_changed",
      "attachment.added",
      "attachment.removed",
    ]);
    expect(manifest.delivery?.retries).toBe("extended");
    expect(manifest.instances).toEqual({ max: 20, itemName: "webhook" });
    expect(manifest.outboundHosts).toEqual(["*"]);
    expect(manifest.settings.find((s) => s.key === "secret")?.generated).toBe(true);
  });

  it("documents a payload example that matches its schema", () => {
    expect(webhookPayloadSchema.parse(examplePayload)).toEqual(examplePayload);
  });
});

describe("sending an event", () => {
  it("POSTs the version 1 payload with names, summary and link, after one API read", async () => {
    const event = sampleEvent("task.status_changed", { id: "ce1:task.status_changed" });
    const api = setUp(event);
    const res = await deliver(plugin, event, { api, settings });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, note: "The receiver answered 200." });

    expect(api.calls.filter((c) => !c.path.startsWith("https://"))).toHaveLength(1);
    const { payload, headers } = sent(api);
    expect(webhookPayloadSchema.parse(payload)).toEqual(payload);
    expect(payload).toMatchObject({
      version: 1,
      id: "ce1:task.status_changed",
      event: "task.status_changed",
      test: false,
      workspace: { id: event.workspaceId },
      project: { key: "PLAT", name: "Platform" },
      actor: { id: event.actor.userId, name: "Bo", via: event.actor.via },
      task: { ref: "PLAT-7", status: "Done", fromStatus: "In progress", depth: 1 },
      comment: null,
      summary: "Bo moved PLAT-7 “Fix login” from In progress to Done.",
      url: "https://ppm.test/workspace/w1/t/PLAT-7",
    });
    expect(payload.data).toEqual(event.data);
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["user-agent"]).toBe("PPM-Webhooks/1");
    expect(headers["ppm-event"]).toBe("task.status_changed");
    expect(headers["ppm-event-id"]).toBe("ce1:task.status_changed");
    expect(headers["ppm-test"]).toBeUndefined();
  });

  it("signs the exact body with the secret, over the timestamp", async () => {
    const event = sampleEvent("task.created", { id: "ce2:task.created" });
    const api = setUp(event);
    await deliver(plugin, event, { api, settings });
    const call = api.calls.find((c) => c.path === RECEIVER);
    const header = call?.headers["ppm-signature"] ?? "";
    const t = Number(/^t=(\d+),v1=[0-9a-f]{64}$/.exec(header)?.[1]);
    expect(Math.abs(t - Date.now() / 1000)).toBeLessThan(60);
    const body = JSON.stringify(call?.body);
    expect(header).toBe(await signature(SECRET, body, t));
    expect(header).not.toBe(await signature("whsec_other", body, t));
    expect(header).not.toBe(await signature(SECRET, body, t + 1));
  });

  it("cuts a long comment at 2,000 characters and says so", async () => {
    const event = sampleEvent("comment.created", { id: "ce3:comment.created" });
    const long = `${"é".repeat(1999)}😀${"x".repeat(3000)}`;
    const api = setUp(event, { details: details(event, { comment: { id: "m1", body: long } }) });
    await deliver(plugin, event, { api, settings });
    const { payload } = sent(api);
    expect(payload.comment?.truncated).toBe(true);
    expect(Array.from(payload.comment?.body ?? "")).toHaveLength(2000);
    expect(payload.comment?.body?.endsWith("😀")).toBe(true);
  });

  it("says which file was attached, with its name, size and type, and never a file address (feature 008)", async () => {
    const event = sampleEvent("attachment.added", { id: "ce4:attachment.added" });
    const attachment = {
      id: "a1",
      kind: "file" as const,
      name: "contract.pdf",
      size: 1_200_000,
      type: "application/pdf",
    };
    const api = setUp(event, {
      details: details(event, { attachment, summary: "Bo attached contract.pdf to PLAT-7." }),
    });
    await deliver(plugin, event, { api, settings });
    const { payload } = sent(api);
    expect(payload.attachment).toEqual(attachment);
    expect(payload.url).toBe("https://ppm.test/workspace/w1/t/PLAT-7");
    expect(JSON.stringify(payload)).not.toContain("/content");
    expect(webhookPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it("sends IDs only, with a generic summary, when the subject can't be read", async () => {
    const event = sampleEvent("task.priority_changed", { id: "ce4:task.priority_changed" });
    const api = fakeApi();
    api.respond("POST", RECEIVER, new Response(null, { status: 204 }));
    const res = await deliver(plugin, event, { api, settings });
    expect(res.status).toBe(200);
    const { payload } = sent(api);
    expect(payload).toMatchObject({ project: null, task: null, comment: null });
    expect(payload.actor.name).toBeNull();
    expect(payload.summary).toBe(fallbackSummary(event));
    expect(payload.url).toBe(api.baseUrl);
  });

  it.each([429, 500])("fails without sending when the details read answers %i", async (status) => {
    const event = sampleEvent("task.created", { id: "ce5:task.created" });
    const api = fakeApi();
    api.respond("GET", `/plugin/events/${encodeURIComponent(event.id)}`, () =>
      Response.json({ code: "RATE_LIMITED", message: "Too many requests." }, { status }),
    );
    const res = await deliver(plugin, event, { api, settings });
    expect(res.status).toBe(500);
    expect(api.calls.some((c) => c.path === RECEIVER)).toBe(false);
  });
});

describe("failures the core retries", () => {
  it.each([
    [500, "The receiver answered 500: down for maintenance"],
    [404, "The receiver answered 404: down for maintenance"],
    [302, "The receiver answered 302: down for maintenance"],
  ])("throws on a %i answer, redirects included", async (status, message) => {
    const event = sampleEvent("task.created", { id: "ce6:task.created" });
    const api = fakeApi();
    api.respond("GET", `/plugin/events/${encodeURIComponent(event.id)}`, details(event));
    api.respond("POST", RECEIVER, () => new Response("down for  maintenance", { status }));
    const res = await deliver(plugin, event, { api, settings });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: message.replace("for  ", "for ") });
  });

  it("says so when the receiver doesn't answer in time, or can't be reached", async () => {
    const event = sampleEvent("task.created", { id: "ce7:task.created" });
    const api = fakeApi();
    api.respond("GET", `/plugin/events/${encodeURIComponent(event.id)}`, details(event));
    api.respond("POST", RECEIVER, () => {
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    });
    let res = await deliver(plugin, event, { api, settings });
    expect(await res.json()).toEqual({
      ok: false,
      error: "The receiver didn't answer within 10 s.",
    });
    api.respond("POST", RECEIVER, () => {
      throw new TypeError("network");
    });
    res = await deliver(plugin, event, { api, settings });
    expect(await res.json()).toEqual({ ok: false, error: "Couldn't reach the receiver." });
  });

  it.each([
    "http://hooks.example.com/ppm",
    "https://127.0.0.1/x",
    "https://169.254.169.254/latest/meta-data/",
    "https://localhost/x",
  ])("never calls an unsafe address: %s", async (url) => {
    const event = sampleEvent("task.created", { id: "ce8:task.created" });
    const api = fakeApi();
    const res = await deliver(plugin, event, { api, settings: { url, secret: SECRET } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "This address can't receive webhooks." });
    expect(api.calls).toHaveLength(0);
  });

  it("fails when the address or secret is missing", async () => {
    const event = sampleEvent("task.created");
    const res = await deliver(plugin, event, { api: fakeApi(), settings: { url: RECEIVER } });
    expect(res.status).toBe(500);
  });
});

describe("test events", () => {
  it("sends the catalog example marked as a test, without reading the API", async () => {
    const event = sampleEvent("comment.created", { id: "test:abc" });
    const api = fakeApi();
    api.respond("POST", RECEIVER, new Response("ok"));
    const res = await deliver(plugin, event, { api, settings, test: true });
    expect(res.status).toBe(200);
    expect(api.calls).toHaveLength(1);
    const { payload, headers } = sent(api);
    expect(payload).toMatchObject({ test: true, summary: TEST_SUMMARY, task: null, comment: null });
    expect(payload.data).toEqual(event.data);
    expect(headers["ppm-test"]).toBe("1");
  });
});

describe("cutText", () => {
  it("keeps short text and never splits a character", () => {
    expect(cutText("abc", 5)).toEqual({ text: "abc", truncated: false });
    expect(cutText("a😀b", 2)).toEqual({ text: "a😀", truncated: true });
  });
});
