/**
 * Feature 011 US4 storage (FR-014, research R9): keys per installation, invisible to other
 * installations and to people; the quota refuses writes past it without losing anything.
 */
import { env } from "cloudflare:workers";
import { PLUGIN_STORAGE_MAX_BYTES, PLUGIN_STORAGE_MAX_KEYS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req } from "../support/fixtures";
import { asPlugin, installSample, tokenFor } from "../support/plugins";
import { team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function pluginToken() {
  const t = await team();
  const installation = await installSample(t);
  return { t, installation, token: await tokenFor(installation.id) };
}

const put = (token: string, key: string, value: string) =>
  call(
    asPlugin(token, `/api/plugin/storage/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: { value },
    }),
  );

describe("plugin storage (US4)", () => {
  it("stores, reads, lists by prefix and deletes keys", async () => {
    const { token } = await pluginToken();
    expect((await put(token, "count:task.completed", "1")).status).toBe(200);
    expect((await put(token, "count:task.completed", "2")).status).toBe(200);
    await put(token, "count:comment.created", "5");
    await put(token, "summary:2026-11-30", "{}");
    const got = await call(asPlugin(token, "/api/plugin/storage/count%3Atask.completed"));
    expect(await json(got)).toEqual({ key: "count:task.completed", value: "2" });
    const listed = await json<{ items: { key: string }[]; nextCursor: string | null }>(
      await call(asPlugin(token, "/api/plugin/storage?prefix=count%3A")),
    );
    expect(listed.items.map((i) => i.key)).toEqual([
      "count:comment.created",
      "count:task.completed",
    ]);
    expect(listed.nextCursor).toBeNull();
    const del = await call(
      asPlugin(token, "/api/plugin/storage/summary%3A2026-11-30", { method: "DELETE" }),
    );
    expect(del.status).toBe(204);
    expect((await call(asPlugin(token, "/api/plugin/storage/summary%3A2026-11-30"))).status).toBe(
      404,
    );
  });

  it("keeps each installation's keys to itself, and closes storage to people", async () => {
    const a = await pluginToken();
    const b = await pluginToken();
    await put(a.token, "secret", "a");
    expect((await call(asPlugin(b.token, "/api/plugin/storage/secret"))).status).toBe(404);
    const listed = await json<{ items: unknown[] }>(
      await call(asPlugin(b.token, "/api/plugin/storage")),
    );
    expect(listed.items).toEqual([]);
    const person = await call(req("/api/plugin/storage/secret", { cookie: a.t.admin.cookie }));
    expect(person.status).toBe(403);
  });

  it("refuses writes past the key quota and the byte quota, losing nothing", async () => {
    const { installation, token } = await pluginToken();
    const now = Date.now();
    // Fill to one key under the limit directly, then the API takes exactly one more.
    const fill = Array.from({ length: PLUGIN_STORAGE_MAX_KEYS - 1 }, (_, i) =>
      env.DB.prepare(
        "insert into plugin_storage (installation_id, key, value, updated_at) values (?, ?, 'v', ?)",
      ).bind(installation.id, `k${i}`, now),
    );
    await env.DB.batch(fill);
    expect((await put(token, "last", "v")).status).toBe(200);
    const full = await put(token, "one-too-many", "v");
    expect(full.status).toBe(409);
    expect(await json(full)).toMatchObject({
      code: "STORAGE_FULL",
      message: "This plugin's storage is full.",
    });
    // Overwriting an existing key is still fine at the key limit.
    expect((await put(token, "last", "w")).status).toBe(200);

    const other = await pluginToken();
    const big = "x".repeat(60_000);
    const keysThatFit = Math.floor(PLUGIN_STORAGE_MAX_BYTES / big.length);
    await env.DB.batch(
      Array.from({ length: keysThatFit }, (_, i) =>
        env.DB.prepare(
          "insert into plugin_storage (installation_id, key, value, updated_at) values (?, ?, ?, ?)",
        ).bind(other.installation.id, `big${i}`, big, now),
      ),
    );
    expect((await put(other.token, "more", big)).status).toBe(409);
    const kept = await env.DB.prepare(
      "select count(*) as n from plugin_storage where installation_id = ?",
    )
      .bind(other.installation.id)
      .first<{ n: number }>();
    expect(kept?.n).toBe(keysThatFit);
  });

  it("lists by a prefix with characters outside the basic plane", async () => {
    const { token } = await pluginToken();
    await put(token, "😀a:1", "x");
    await put(token, "😀b:1", "x");
    const listed = await json<{ items: { key: string }[] }>(
      await call(asPlugin(token, `/api/plugin/storage?prefix=${encodeURIComponent("😀a")}`)),
    );
    expect(listed.items.map((i) => i.key)).toEqual(["😀a:1"]);
  });

  it("validates keys and values", async () => {
    const { token } = await pluginToken();
    expect((await put(token, "k".repeat(201), "v")).status).toBe(422);
    expect((await put(token, "k", "v".repeat(65_537))).status).toBe(422);
    // The limit is bytes: 30,000 three-byte characters are too many.
    expect((await put(token, "k", "€".repeat(30_000))).status).toBe(422);
  });

  it("stays within 3 queries per storage call", async () => {
    const { token } = await pluginToken();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: (await team()).admin.cookie }), { DB: counter.db });
    const via = (r: Request) => callWith(r, { DB: counter.db });
    await expectBudget(counter, 3, () =>
      via(asPlugin(token, "/api/plugin/storage/a", { method: "PUT", body: { value: "1" } })),
    );
    await expectBudget(counter, 3, () => via(asPlugin(token, "/api/plugin/storage/a")));
    await expectBudget(counter, 3, () => via(asPlugin(token, "/api/plugin/storage")));
    await expectBudget(counter, 3, () =>
      via(asPlugin(token, "/api/plugin/storage/a", { method: "DELETE" })),
    );
  });
});
