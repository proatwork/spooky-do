/**
 * Feature 011 at the spec's defined size (Performance and Query Budget; Edge Cases "Huge
 * changes"): a 10,000-task re-map fanned out to 10 installations is 100,000 deliveries, written
 * by the drain in bounded pages without loss, and sent by the worker in claims of 50 with a fixed
 * number of queries each.
 */
import { env } from "cloudflare:workers";
import { definePlugin } from "@ppm/plugin-kit";
import { PLUGIN_DELIVERY_CLAIM } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { deliverDue } from "../../src/jobs/plugins";
import { pluginFanOut } from "../../src/plugins/fan-out";
import { DRAIN_PAGE_SIZE, drainPage } from "../../src/repositories/outbox";
import { team } from "../support/projects";
import { countingD1 } from "../support/query-budget";

const TASKS = 10_000;
const INSTALLATIONS = 10;
/**
 * 006's page (changes, follows, assignees, members, settings, the claiming batch) plus one for
 * subject refs; the plugin inserts ride in the batch, and moves carry their categories.
 */
const DRAIN_PAGE_QUERIES = 7;
/** Claim, installations, outcomes. */
const DELIVERY_ROUND_QUERIES = 3;
const BENCH_TIMEOUT_MS = 300_000;

const benchPlugins = Array.from({ length: INSTALLATIONS }, (_, i) => ({
  binding: `PLUGIN_BENCH_${i}`,
  manifest: definePlugin({
    id: `bench-${i}`,
    name: `Bench ${i}`,
    version: "1.0.0",
    description: "Bench subscriber.",
    events: [{ name: "task.completed", version: 1 }],
    scopes: [],
    settings: [],
    schedules: [],
    outboundHosts: [],
  }),
}));

describe("plugin deliveries at the defined size", () => {
  it(
    "fans a 10,000-task re-map out to 10 installations without loss, in bounded pages",
    async () => {
      const t = await team();
      const now = Date.now();
      await env.DB.batch([
        env.DB.prepare(`update change_event set delivered_at = ?1 where delivered_at is null`).bind(
          now,
        ),
        ...benchPlugins.map((p, i) =>
          env.DB.prepare(
            `insert into plugin_installation (id, workspace_id, plugin_id, robot_user_id, base_url,
              installed_by, installed_at, updated_at)
             values (?1, ?2, ?3, ?4, 'https://ppm.test', ?4, ?5, ?5)`,
          ).bind(`bench-inst-${i}`, t.workspaceId, p.manifest.id, t.admin.id, now),
        ),
        // A re-map (009) of 10,000 tasks into a done column: one recorded move per task.
        env.DB.prepare(
          `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${TASKS})
           insert into change_event (id, workspace_id, subject_type, subject_id, action, actor_id,
             via, changes, sequence, created_at)
           select 'bench-ce-' || printf('%05d', i), ?1, 'task', 'bench-task-' || i, 'task.moved',
             ?2, 'app', json_object('columnId', 'wfc_done', 'fromColumnId', 'wfc_todo',
               'category', 'done', 'fromCategory', 'todo', 'reason', 'remap'), 2, ?3 + i from k`,
        ).bind(t.workspaceId, t.admin.id, now),
      ]);

      const counting = countingD1(env.DB);
      const fanOut = pluginFanOut(benchPlugins);
      let pages = 0;
      let created = 0;
      let worstPage = 0;
      const started = performance.now();
      for (;;) {
        counting.reset();
        const page = await drainPage(counting.db, DRAIN_PAGE_SIZE, fanOut);
        worstPage = Math.max(worstPage, counting.count());
        if (page.claimed === 0) break;
        pages++;
        created += page.pluginDeliveries;
      }
      const elapsed = performance.now() - started;
      console.log(`fan-out: ${created} deliveries in ${pages} pages, ${elapsed.toFixed(0)} ms`);
      expect(pages).toBe(TASKS / DRAIN_PAGE_SIZE);
      expect(worstPage).toBeLessThanOrEqual(DRAIN_PAGE_QUERIES);
      expect(created).toBe(TASKS * INSTALLATIONS);
      const stored = await env.DB.prepare(
        `select count(*) as n, count(distinct installation_id || idempotency_key) as keys
         from plugin_delivery where installation_id like 'bench-inst-%'`,
      ).first<{ n: number; keys: number }>();
      expect(stored).toEqual({ n: TASKS * INSTALLATIONS, keys: TASKS * INSTALLATIONS });

      // The worker sends them in claims of 50, with the same queries per claim at any backlog.
      const workerEnv = {
        ...env,
        DB: counting.db,
        PLUGIN_QUEUE: { send: async () => {}, sendBatch: async () => {} },
      } as unknown as Env;
      for (let round = 0; round < 3; round++) {
        counting.reset();
        await deliverDue(workerEnv);
        expect(counting.count()).toBeLessThanOrEqual(DELIVERY_ROUND_QUERIES);
      }
      const attempted = await env.DB.prepare(
        "select count(*) as n from plugin_delivery where attempts > 0 and installation_id like 'bench-inst-%'",
      ).first<{ n: number }>();
      expect(attempted?.n).toBe(3 * PLUGIN_DELIVERY_CLAIM);
    },
    BENCH_TIMEOUT_MS,
  );
});
