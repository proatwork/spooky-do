import {
  EVENT_CATALOG,
  PLUGIN_STORAGE_MAX_BYTES,
  PLUGIN_STORAGE_MAX_KEY_LENGTH,
  PLUGIN_STORAGE_MAX_KEYS,
  PLUGIN_STORAGE_MAX_VALUE_LENGTH,
} from "@ppm/shared";
import { describe, expect, it } from "vitest";
import {
  apiError,
  deliver,
  FAKE_INSTALLATION,
  FAKE_STORAGE_PAGE_SIZE,
  FAKE_TIME,
  fakeApi,
  postToPlugin,
  runScheduled,
  sampleEvent,
} from "../src/harness";
import {
  ApiCallError,
  apiClient,
  createPlugin,
  type EventContext,
  type ScheduledContext,
} from "../src/index";

describe("sampleEvent", () => {
  it.each(EVENT_CATALOG.map((e) => e.name))("builds a valid %s from the catalog", (name) => {
    const event = sampleEvent(name);
    expect(event.name).toBe(name);
    expect(event.version).toBe(1);
    expect(event.id).toContain(name);
    expect(event.workspaceId).toBe(FAKE_INSTALLATION.workspaceId);
  });

  it("makes task events about the task and project events about the project", () => {
    expect(sampleEvent("task.completed", { data: { taskId: "t9" } }).subject).toEqual({
      type: "task",
      id: "t9",
      ref: "ONB-12",
    });
    expect(sampleEvent("project.updated", { data: { projectId: "p9" } }).subject).toEqual({
      type: "project",
      id: "p9",
      ref: "ONB",
    });
  });

  it.each(["member.joined", "workflow.updated"] as const)(
    "makes %s (no task or project in data) about the sample project",
    (name) => {
      expect(sampleEvent(name).subject).toEqual({ type: "project", id: "p1", ref: "ONB" });
    },
  );

  it("applies overrides, merging data over the example", () => {
    const event = sampleEvent("task.completed", {
      id: "e9",
      sequence: 7,
      actor: { userId: "robot", via: "plugin" },
      data: { taskId: "t9" },
    });
    expect(event).toMatchObject({ id: "e9", sequence: 7, actor: { via: "plugin" } });
    expect(event.data).toEqual({ taskId: "t9", columnId: "c3", category: "done" });
  });

  it("refuses data the payload schema doesn't allow", () => {
    expect(() => sampleEvent("task.completed", { data: { category: "nope" } })).toThrow();
  });

  it("refuses an unknown event", () => {
    expect(() => sampleEvent("task.exploded" as never)).toThrow(/No catalog event/);
  });
});

describe("fakeApi", () => {
  it("records calls and serves stubs by path, with and without the query", async () => {
    const fake = fakeApi();
    fake.respond("GET", "/workspaces/w1/tasks/t1", { task: { id: "t1" } });
    fake.respond("post", "/things", (call) => ({ echo: call.body }));
    const api = apiClient(fake, fake.fetch);
    expect(await api.get("/workspaces/w1/tasks/t1?x=1")).toEqual({ task: { id: "t1" } });
    expect(await api.post("/things", { a: 1 })).toEqual({ echo: { a: 1 } });
    expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /workspaces/w1/tasks/t1?x=1",
      "POST /things",
    ]);
    expect(fake.calls[1]?.headers.authorization).toBe(`Bearer ${fake.token}`);
  });

  it("prefers a stub with the exact query over one without", async () => {
    const fake = fakeApi();
    fake.respond("GET", "/list", { page: 1 });
    fake.respond("GET", "/list?page=2", { page: 2 });
    const api = apiClient(fake, fake.fetch);
    expect(await api.get("/list?page=2")).toEqual({ page: 2 });
    expect(await api.get("/list?page=3")).toEqual({ page: 1 });
  });

  it("matches stubs registered with characters the URL encodes", async () => {
    const fake = fakeApi();
    fake.respond("GET", "/search?q=a b", { hit: true });
    expect(await apiClient(fake, fake.fetch).get("/search?q=a b")).toEqual({ hit: true });
  });

  it("works with a base URL that ends in a slash", async () => {
    const fake = fakeApi({ baseUrl: "https://ppm.test/" });
    fake.respond("GET", "/x", { ok: true });
    expect(await apiClient(fake, fake.fetch).get("/x")).toEqual({ ok: true });
  });

  it("answers 204 for an undefined stub and passes a Response through, every time", async () => {
    const fake = fakeApi();
    fake.respond("DELETE", "/x", undefined);
    fake.respond("GET", "/gone", apiError(410, "GONE", "Gone."));
    const api = apiClient(fake, fake.fetch);
    expect(await api.delete("/x")).toBeUndefined();
    for (let i = 0; i < 2; i++) {
      await expect(api.get("/gone")).rejects.toMatchObject({ status: 410, code: "GONE" });
    }
  });

  it("answers NOT_FOUND to unstubbed routes, in the core's error shape", async () => {
    const fake = fakeApi();
    const error = await apiClient(fake, fake.fetch)
      .get("/nothing")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiCallError);
    expect(error).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("refuses a wrong token before any stub, and still records the call", async () => {
    const fake = fakeApi();
    fake.respond("GET", "/x", { ok: true });
    const api = apiClient({ baseUrl: fake.baseUrl, token: "other" }, fake.fetch);
    await expect(api.get("/x")).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(fake.calls).toHaveLength(1);
  });

  it("serves outbound hosts by full URL", async () => {
    const fake = fakeApi();
    fake.respond("POST", "https://hooks.example.com/in", { ok: true });
    const res = await fake.fetch("https://hooks.example.com/in", { method: "POST", body: "raw" });
    expect(await res.json()).toEqual({ ok: true });
    expect(fake.calls[0]).toMatchObject({ path: "https://hooks.example.com/in", body: "raw" });
  });

  it("keeps storage in memory: put, get, list, delete", async () => {
    const fake = fakeApi();
    const { storage } = apiClient(fake, fake.fetch);
    expect(await storage.get("a/b")).toBeNull();
    const before = Date.now();
    await storage.put("a/b", "1");
    await storage.put("c", "2");
    expect(fake.storage.get("a/b")).toBe("1");
    expect(await storage.get("a/b")).toBe("1");
    const all = await storage.list();
    expect(all.items.map((i) => i.key)).toEqual(["a/b", "c"]);
    expect(all.items[0]?.updatedAt).toBeGreaterThanOrEqual(before);
    expect((await storage.list("a")).items.map((i) => i.key)).toEqual(["a/b"]);
    expect((await storage.list("", "a/b")).items.map((i) => i.key)).toEqual(["c"]);
    await storage.delete("a/b");
    expect(fake.storage.has("a/b")).toBe(false);
  });

  it("pages storage listings with a cursor, under a prefix", async () => {
    const fake = fakeApi();
    fake.storage.set("other", "v");
    for (let i = 0; i < FAKE_STORAGE_PAGE_SIZE + 5; i++) {
      fake.storage.set(`k${String(i).padStart(3, "0")}`, "v");
    }
    const { storage } = apiClient(fake, fake.fetch);
    const first = await storage.list("k");
    expect(first.items).toHaveLength(FAKE_STORAGE_PAGE_SIZE);
    expect(first.items[0]?.updatedAt).toBe(FAKE_TIME);
    const second = await storage.list("k", first.nextCursor);
    expect(second.items).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
  });

  it("accepts keys and values at the limits and refuses past them", async () => {
    const fake = fakeApi();
    const { storage } = apiClient(fake, fake.fetch);
    const longest = "k".repeat(PLUGIN_STORAGE_MAX_KEY_LENGTH);
    await storage.put(longest, "v".repeat(PLUGIN_STORAGE_MAX_VALUE_LENGTH));
    expect(fake.storage.has(longest)).toBe(true);
    await expect(storage.put(`${longest}k`, "v")).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_FAILED",
    });
    await expect(
      storage.put("k", "v".repeat(PLUGIN_STORAGE_MAX_VALUE_LENGTH + 1)),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(storage.put("", "v")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("refuses a non-string value and a badly encoded key", async () => {
    const fake = fakeApi();
    const headers = { authorization: `Bearer ${fake.token}` };
    const url = `${fake.baseUrl}/api/plugin/storage`;
    const nonString = await fake.fetch(`${url}/k`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ value: 3 }),
    });
    expect(nonString.status).toBe(400);
    const badKey = await fake.fetch(`${url}/%zz`, { headers });
    expect(badKey.status).toBe(400);
  });

  it("refuses a new key past the key quota, but overwrites fine", async () => {
    const fake = fakeApi();
    const { storage } = apiClient(fake, fake.fetch);
    for (let i = 0; i < PLUGIN_STORAGE_MAX_KEYS; i++) fake.storage.set(`k${i}`, "");
    await expect(storage.put("one-more", "v")).rejects.toMatchObject({
      status: 409,
      code: "STORAGE_FULL",
    });
    await storage.put("k0", "overwrite is fine");
    expect(fake.storage.has("one-more")).toBe(false);
  });

  it("counts the byte quota in UTF-8 value bytes, like the core", async () => {
    const fake = fakeApi();
    const { storage } = apiClient(fake, fake.fetch);
    // "é" is 2 bytes: fill to exactly the quota with 2-byte characters.
    const chunk = "é".repeat(PLUGIN_STORAGE_MAX_VALUE_LENGTH / 2);
    const chunks = PLUGIN_STORAGE_MAX_BYTES / PLUGIN_STORAGE_MAX_VALUE_LENGTH;
    for (let i = 0; i < chunks; i++) await storage.put(`big${i}`, chunk);
    await expect(storage.put("one-byte", "v")).rejects.toMatchObject({ code: "STORAGE_FULL" });
    expect(fake.storage.size).toBe(chunks);
    await storage.put("big0", `${chunk.slice(1)}v`);
  });

  it("lets a stub override a storage route", async () => {
    const fake = fakeApi();
    fake.respond("PUT", "/plugin/storage/k", apiError(409, "STORAGE_FULL"));
    await expect(apiClient(fake, fake.fetch).storage.put("k", "v")).rejects.toMatchObject({
      code: "STORAGE_FULL",
    });
  });
});

describe("deliver and runScheduled", () => {
  const events: EventContext[] = [];
  const runs: ScheduledContext[] = [];
  const plugin = createPlugin({
    async onEvent(ctx) {
      events.push(ctx);
      if (ctx.settings.fail) throw new Error("asked to fail");
      await ctx.api.storage.put("last", ctx.event.id);
    },
    async onScheduled(ctx) {
      runs.push(ctx);
      await ctx.api.storage.put("ran", `${ctx.run.cron}@${ctx.run.scheduledTime}`);
    },
  });

  it("delivers an event with settings and the fake API", async () => {
    const api = fakeApi();
    const event = sampleEvent("comment.created", { workspaceId: "w2" });
    const res = await deliver(plugin, event, { api, settings: { greeting: "hi" }, attempt: 3 });
    expect(res.status).toBe(200);
    expect(api.storage.get("last")).toBe(event.id);
    const ctx = events.at(-1);
    expect(ctx?.delivery).toEqual({ id: "dlv1", attempt: 3 });
    expect(ctx?.settings).toEqual({ greeting: "hi" });
    expect(ctx?.installation).toEqual({ ...FAKE_INSTALLATION, workspaceId: "w2" });
  });

  it("takes a delivery ID and installation", async () => {
    const api = fakeApi();
    const installation = { id: "inst9", workspaceId: "w9", robotUserId: "robot9" };
    await deliver(plugin, sampleEvent("task.completed"), { api, deliveryId: "d9", installation });
    expect(events.at(-1)?.delivery.id).toBe("d9");
    expect(events.at(-1)?.installation).toEqual(installation);
  });

  it("returns the plugin's 500 when the handler throws", async () => {
    const api = fakeApi();
    const res = await deliver(plugin, sampleEvent("task.completed"), {
      api,
      settings: { fail: true },
    });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "asked to fail" });
  });

  it("runs a scheduled task with defaults", async () => {
    const api = fakeApi();
    const res = await runScheduled(plugin, { api, cron: "0 6 * * *" });
    expect(res.status).toBe(200);
    expect(api.storage.get("ran")).toBe(`0 6 * * *@${FAKE_TIME}`);
    expect(runs.at(-1)?.installation).toEqual(FAKE_INSTALLATION);
    expect(runs.at(-1)?.settings).toEqual({});
  });

  it("runs a scheduled task with every option", async () => {
    const api = fakeApi();
    const installation = { id: "inst9", workspaceId: "w9", robotUserId: "robot9" };
    await runScheduled(plugin, {
      api,
      cron: "*/5 * * * *",
      scheduledTime: 123,
      settings: { on: true },
      runId: "r9",
      installation,
    });
    const ctx = runs.at(-1);
    expect(ctx?.run).toEqual({ id: "r9", cron: "*/5 * * * *", scheduledTime: 123 });
    expect(ctx?.settings).toEqual({ on: true });
    expect(ctx?.installation).toEqual(installation);
  });

  it("posts raw bodies, with or without the fake API", async () => {
    expect((await postToPlugin(plugin, "/events", "{nope")).status).toBe(400);
    const api = fakeApi();
    const body = {
      delivery: { id: "d1", attempt: 1 },
      installation: FAKE_INSTALLATION,
      event: sampleEvent("task.completed"),
      settings: {},
      api: { baseUrl: api.baseUrl, token: api.token },
    };
    expect((await postToPlugin(plugin, "/events", body, api)).status).toBe(200);
    expect(api.storage.has("last")).toBe(true);
  });
});
