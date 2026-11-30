/**
 * The sample plugin, in the Workers runtime, against the fake harness (constitution V; feature
 * 011 research R12). Copy these tests with the template.
 */
import { manifestSchema, PLUGIN_PATHS } from "@ppm/plugin-kit";
import {
  apiError,
  deliver,
  fakeApi,
  postToPlugin,
  runScheduled,
  sampleEvent,
} from "@ppm/plugin-kit/harness";
import { describe, expect, it } from "vitest";
import plugin from "../src/index";
import { countKey, summaryKey } from "../src/keys";
import manifest from "../src/manifest";

const DAILY = "0 6 * * *";

describe("manifest", () => {
  it("is valid and declares the daily schedule", () => {
    expect(manifestSchema.parse(manifest)).toEqual(manifest);
    expect(manifest.schedules).toEqual([DAILY]);
  });
});

describe("events", () => {
  it("counts each event it receives, per event name", async () => {
    const api = fakeApi();
    for (const event of [
      sampleEvent("task.completed", { id: "e1" }),
      sampleEvent("task.completed", { id: "e2" }),
      sampleEvent("comment.created", { id: "e3" }),
    ]) {
      const res = await deliver(plugin, event, { api });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(api.storage.get(countKey("task.completed"))).toBe("2");
    expect(api.storage.get(countKey("comment.created"))).toBe("1");
  });

  it("calls the API with the delivery's token", async () => {
    const api = fakeApi({ token: "ppm_pl.this-delivery" });
    await deliver(plugin, sampleEvent("task.completed"), { api });
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /plugin/storage/count%3Atask.completed",
      "PUT /plugin/storage/count%3Atask.completed",
    ]);
    expect(api.calls.every((c) => c.headers.authorization === "Bearer ppm_pl.this-delivery")).toBe(
      true,
    );
  });

  it("answers 500 when the API refuses, so the core retries", async () => {
    const api = fakeApi();
    api.respond("PUT", "/plugin/storage/count%3Atask.completed", apiError(409, "STORAGE_FULL"));
    const res = await deliver(plugin, sampleEvent("task.completed"), { api });
    expect(res.status).toBe(500);
    expect(api.storage.size).toBe(0);
  });
});

describe("scheduled run", () => {
  it("writes the day's summary with the counts", async () => {
    const api = fakeApi();
    api.storage.set(countKey("task.completed"), "4");
    const scheduledTime = Date.UTC(2026, 10, 30, 6, 0);
    const res = await runScheduled(plugin, { api, cron: DAILY, scheduledTime });
    expect(res.status).toBe(200);
    const summary = api.storage.get(summaryKey(scheduledTime));
    expect(summaryKey(scheduledTime)).toBe("summary:2026-11-30");
    expect(JSON.parse(summary ?? "null")).toEqual({ "task.completed": 4, "comment.created": 0 });
  });
});

describe("protocol", () => {
  it("answers 400 to an invalid body", async () => {
    const api = fakeApi();
    const invalid = await postToPlugin(plugin, PLUGIN_PATHS.events, { event: {} }, api);
    expect(invalid.status).toBe(400);
    const notJson = await postToPlugin(plugin, PLUGIN_PATHS.scheduled, "{nope", api);
    expect(notJson.status).toBe(400);
    expect(api.calls).toEqual([]);
  });

  it("answers 404 to an unknown path", async () => {
    const res = await postToPlugin(plugin, "/hooks", {});
    expect(res.status).toBe(404);
  });
});
