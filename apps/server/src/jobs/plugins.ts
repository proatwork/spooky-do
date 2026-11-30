/**
 * The `ppm-plugins` worker (feature 011 research R7, R8, R10): claims due deliveries and calls
 * each plugin's Worker through its service binding, with a fresh 15-minute token and the plugin's
 * timeout; records each answer on its row, which schedules the retry. Also runs scheduled tasks
 * claimed by the minute cron.
 */
import type { PluginManifest } from "@ppm/plugin-kit";
import { matchesCron, PLUGIN_ANSWER_MAX_LENGTH, PLUGIN_CALLS_IN_FLIGHT } from "@ppm/shared";
import { readConfig } from "../env";
import { errorMessage } from "../i18n";
import { PLUGIN_REGISTRY, pluginBinding, registeredPlugin, timeoutFor } from "../plugins/registry";
import { decryptedSettings, type StoredSettings } from "../plugins/settings";
import { mintPluginToken } from "../plugins/token";
import { clock } from "../ports/clock";
import { type PluginJob, wakePlugins } from "../ports/jobs";
import {
  type ClaimedDelivery,
  claimDueDeliveries,
  claimRuns,
  type DeliveryOutcome,
  type DeliveryTarget,
  deliveryTargets,
  finishRun,
  hasDueDeliveries,
  pendingRun,
  recordOutcomes,
} from "../repositories/plugin-deliveries";
import { UNINSTALLED_ANSWER } from "../repositories/plugins";

/** The plugin protocol's paths (research R10). The host part is ignored by service bindings. */
export const PLUGIN_EVENTS_URL = "https://plugin/events";
export const PLUGIN_SCHEDULED_URL = "https://plugin/scheduled";
const MS_PER_MINUTE = 60_000;
/** Cloudflare Queues' `sendBatch` takes at most this many messages. */
export const QUEUE_SEND_BATCH_MAX = 100;

function shortAnswer(text: string): string {
  return text.slice(0, PLUGIN_ANSWER_MAX_LENGTH);
}

interface CallResult {
  ok: boolean;
  status: number | null;
  answer: string | null;
}

/** POSTs a protocol body to a plugin, stopping at its timeout (FR-009). */
async function callPlugin(
  binding: Fetcher,
  url: string,
  body: unknown,
  timeoutMs: number,
): Promise<CallResult> {
  try {
    const res = await binding.fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text().catch(() => "");
    return { ok: res.ok, status: res.status, answer: text ? shortAnswer(text) : null };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      ok: false,
      status: null,
      answer: timedOut
        ? `Timed out after ${timeoutMs / 1000} s.`
        : shortAnswer(`Call failed: ${error instanceof Error ? error.name : "unknown error"}.`),
    };
  }
}

/** What every call carries besides its own part: installation, settings and API access. */
async function callContext(env: Env, target: DeliveryTarget, manifest: PluginManifest) {
  const config = readConfig(env as unknown as Record<string, unknown>);
  const now = clock().now();
  return {
    installation: {
      id: target.id,
      workspaceId: target.workspaceId,
      robotUserId: target.robotUserId,
    },
    settings: await decryptedSettings(
      manifest,
      JSON.parse(target.settings) as StoredSettings,
      config.secretsKey,
    ),
    api: {
      baseUrl: target.baseUrl,
      token: await mintPluginToken(
        config.authSecret,
        {
          pluginId: target.pluginId,
          installationId: target.id,
          scopesVersion: target.scopesVersion,
        },
        now,
      ),
    },
  };
}

/** Why a delivery or run can't be sent at all, or null when it can. */
function refusal(env: Env, target: DeliveryTarget | undefined) {
  if (!target?.live) return { answer: UNINSTALLED_ANSWER, final: true };
  // Archived after the claim: retried like any failure; claims skip archived workspaces.
  if (target.workspaceArchived) return { answer: errorMessage("WORKSPACE_ARCHIVED"), final: false };
  const entry = registeredPlugin(target.pluginId);
  const binding = pluginBinding(env, target.pluginId);
  // Spec Edge Cases: removed from the deployment; retried like any failure.
  if (!entry || !binding) return { answer: errorMessage("PLUGIN_UNAVAILABLE"), final: false };
  return null;
}

async function deliverOne(
  env: Env,
  d: ClaimedDelivery,
  target: DeliveryTarget | undefined,
): Promise<DeliveryOutcome> {
  const refused = refusal(env, target);
  if (refused || !target) {
    return {
      id: d.id,
      attempts: d.attempts,
      ok: false,
      status: null,
      ...refused,
    } as DeliveryOutcome;
  }
  const manifest = registeredPlugin(target.pluginId)?.manifest as PluginManifest;
  const binding = pluginBinding(env, target.pluginId) as Fetcher;
  try {
    const context = await callContext(env, target, manifest);
    const result = await callPlugin(
      binding,
      PLUGIN_EVENTS_URL,
      { delivery: { id: d.id, attempt: d.attempts }, ...context, event: JSON.parse(d.payload) },
      timeoutFor(target.pluginId),
    );
    return { id: d.id, attempts: d.attempts, ...result };
  } catch (error) {
    console.error("plugin delivery failed", error instanceof Error ? error.name : "unknown");
    return { id: d.id, attempts: d.attempts, ok: false, status: null, answer: null };
  }
}

/** Runs `work` over `items` with at most `limit` in flight. */
async function inFlight<T, R>(items: readonly T[], limit: number, work: (t: T) => Promise<R>) {
  const out: R[] = [];
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      out.push(await work(item));
    }
  });
  await Promise.all(lanes);
  return out;
}

/**
 * One round of deliveries (research R7): claim, call (at most PLUGIN_CALLS_IN_FLIGHT per
 * installation), record. A full claim wakes another round.
 */
export async function deliverDue(env: Env, limit?: number): Promise<{ delivered: number }> {
  const claimed = await claimDueDeliveries(env.DB, clock().now(), limit);
  if (claimed.length === 0) return { delivered: 0 };
  const targets = await deliveryTargets(
    env.DB,
    claimed.map((d) => d.installationId),
  );
  const byInstallation = Map.groupBy(claimed, (d) => d.installationId);
  const outcomes = (
    await Promise.all(
      [...byInstallation].map(([installationId, items]) =>
        inFlight(items, PLUGIN_CALLS_IN_FLIGHT, (d) =>
          deliverOne(env, d, targets.get(installationId)),
        ),
      ),
    )
  ).flat();
  await recordOutcomes(env.DB, outcomes, clock().now());
  // Claims are capped per installation, so a short claim doesn't mean the backlog is empty:
  // keep going until a claim comes back empty.
  await wakePlugins(env.PLUGIN_QUEUE);
  return { delivered: outcomes.filter((o) => o.ok).length };
}

/** Calls a plugin's `/scheduled` for one claimed run (research R8). Runs aren't retried. */
export async function runScheduled(env: Env, runId: string): Promise<boolean> {
  const run = await pendingRun(env.DB, runId);
  if (!run) return false;
  const target = (await deliveryTargets(env.DB, [run.installationId])).get(run.installationId);
  if (refusal(env, target) || !target) {
    await finishRun(env.DB, runId, false);
    return false;
  }
  const manifest = registeredPlugin(target.pluginId)?.manifest as PluginManifest;
  const binding = pluginBinding(env, target.pluginId) as Fetcher;
  let context: Awaited<ReturnType<typeof callContext>>;
  try {
    context = await callContext(env, target, manifest);
  } catch (error) {
    console.error("plugin run failed", error instanceof Error ? error.name : "unknown");
    await finishRun(env.DB, runId, false);
    return false;
  }
  const result = await callPlugin(
    binding,
    PLUGIN_SCHEDULED_URL,
    {
      run: { id: run.id, cron: run.cron, scheduledTime: run.minute * MS_PER_MINUTE },
      ...context,
    },
    timeoutFor(target.pluginId),
  );
  await finishRun(env.DB, runId, result.ok);
  return result.ok;
}

export async function pluginBatch(batch: MessageBatch<PluginJob>, env: Env): Promise<void> {
  let deliver = false;
  for (const message of batch.messages) {
    if (message.body.kind === "run") {
      await runScheduled(env, message.body.runId).catch((error) =>
        console.error("plugin run failed", error instanceof Error ? error.name : "unknown"),
      );
    } else deliver = true;
  }
  // Wake-ups are idempotent: one round serves them all.
  if (deliver) await deliverDue(env);
  batch.ackAll();
}

/**
 * The minute cron's part (research R7, R8): claim this minute's scheduled runs and enqueue them,
 * and wake the worker when deliveries are due (retries, or a lost wake-up).
 */
export async function pluginCron(env: Env, scheduledTime: number): Promise<void> {
  const minute = Math.floor(scheduledTime / MS_PER_MINUTE);
  const due = PLUGIN_REGISTRY.flatMap(({ manifest }) =>
    manifest.schedules
      .filter((cron) => matchesCron(cron, scheduledTime))
      .map((cron) => ({ pluginId: manifest.id, cron })),
  );
  const runIds = await claimRuns(env.DB, due, minute);
  for (let i = 0; i < runIds.length; i += QUEUE_SEND_BATCH_MAX) {
    const chunk = runIds.slice(i, i + QUEUE_SEND_BATCH_MAX);
    try {
      await env.PLUGIN_QUEUE.sendBatch(
        chunk.map((runId) => ({ body: { kind: "run", runId } satisfies PluginJob })),
      );
    } catch (error) {
      // Unsent runs would stay pending forever: mark them failed (review finding).
      console.error("plugin run enqueue failed", String(error));
      await Promise.all(chunk.map((runId) => finishRun(env.DB, runId, false)));
    }
  }
  if (await hasDueDeliveries(env.DB, clock().now())) await wakePlugins(env.PLUGIN_QUEUE);
}
