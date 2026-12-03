/**
 * The `ppm-plugins` worker (feature 011 research R7, R8, R10): claims due deliveries and calls
 * each plugin's Worker through its service binding, with a fresh 15-minute token and the plugin's
 * timeout; records each answer on its row, which schedules the retry. Also runs scheduled tasks
 * claimed by the minute cron.
 */
import type { PluginManifest } from "@ppm/plugin-kit";
import {
  matchesCron,
  PLUGIN_ANSWER_MAX_LENGTH,
  PLUGIN_CALLS_IN_FLIGHT,
  workspaceSettingsPath,
} from "@ppm/shared";
import { pluginDisabledEmail } from "../email/plugin-disabled";
import { fromOf, senderForSetup } from "../email/sender";
import { readConfig } from "../env";
import { errorMessage } from "../i18n";
import { PLUGIN_REGISTRY, pluginBinding, registeredPlugin, timeoutFor } from "../plugins/registry";
import { decryptedSettings, type StoredSettings } from "../plugins/settings";
import { mintPluginToken } from "../plugins/token";
import { clock } from "../ports/clock";
import { type PluginJob, wakePlugins } from "../ports/jobs";
import { getSetup } from "../repositories/email-setup";
import {
  type AutoDisabled,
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
import { DISABLED_ANSWER, UNINSTALLED_ANSWER, workspaceAdminEmails } from "../repositories/plugins";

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

/**
 * Why a delivery or run can't be sent at all, or null when it can. Every refusal is the core's
 * doing, so none counts toward auto-disable (012 FR-005). A test may go to a disabled
 * installation, so an admin can check a fix before turning it back on (012 R9).
 */
function refusal(env: Env, target: DeliveryTarget | undefined, opts: { test?: boolean } = {}) {
  if (!target?.live) return { answer: UNINSTALLED_ANSWER, final: true, coreCaused: true };
  if (target.disabled && !opts.test) {
    return { answer: DISABLED_ANSWER, final: true, coreCaused: true };
  }
  // Archived after the claim: retried like any failure; claims skip archived workspaces.
  if (target.workspaceArchived) {
    return { answer: errorMessage("WORKSPACE_ARCHIVED"), final: false, coreCaused: true };
  }
  const entry = registeredPlugin(target.pluginId);
  const binding = pluginBinding(env, target.pluginId);
  // Spec Edge Cases: removed from the deployment; retried like any failure.
  if (!entry || !binding) {
    return { answer: errorMessage("PLUGIN_UNAVAILABLE"), final: false, coreCaused: true };
  }
  return null;
}

/** Calls the plugin with one claimed delivery and says how it went; never throws. */
export async function deliverOne(
  env: Env,
  d: ClaimedDelivery,
  target: DeliveryTarget | undefined,
): Promise<DeliveryOutcome> {
  const base = {
    id: d.id,
    installationId: d.installationId,
    attempts: d.attempts,
    maxAttempts: d.maxAttempts,
    test: d.test,
  };
  const refused = refusal(env, target, { test: d.test });
  if (refused || !target) {
    return { ...base, ok: false, status: null, ...refused } as DeliveryOutcome;
  }
  const manifest = registeredPlugin(target.pluginId)?.manifest as PluginManifest;
  const binding = pluginBinding(env, target.pluginId) as Fetcher;
  try {
    const context = await callContext(env, target, manifest);
    const delivery = { id: d.id, attempt: d.attempts, ...(d.test ? { test: true } : {}) };
    const result = await callPlugin(
      binding,
      PLUGIN_EVENTS_URL,
      { delivery, ...context, event: JSON.parse(d.payload) },
      timeoutFor(target.pluginId),
    );
    return { ...base, ...result };
  } catch (error) {
    console.error("plugin delivery failed", error instanceof Error ? error.name : "unknown");
    return { ...base, ok: false, status: null, answer: null };
  }
}

/**
 * Emails each workspace's admins that an installation was turned off after repeated failures
 * (012 R16), through the deployment's email provider. Without one set up and on, nothing is sent:
 * the Plugins page shows it anyway. Never throws.
 */
export async function notifyDisabled(env: Env, disabled: readonly AutoDisabled[]): Promise<void> {
  if (disabled.length === 0) return;
  try {
    const setup = await getSetup(env.DB);
    if (setup?.enabled !== 1) return;
    const config = readConfig(env as unknown as Record<string, unknown>);
    const sender = await senderForSetup(setup, config.secretsKey, env.EMAIL_API_BASE_URL);
    const recipients = await workspaceAdminEmails(
      env.DB,
      disabled.map((d) => d.workspaceId),
    );
    for (const d of disabled) {
      const manifest = registeredPlugin(d.pluginId)?.manifest;
      const item = manifest?.instances?.itemName ?? "plugin";
      const name = d.name ?? manifest?.name ?? d.pluginId;
      for (const r of recipients.filter((x) => x.workspaceId === d.workspaceId)) {
        const message = pluginDisabledEmail({
          to: r.email,
          item,
          name,
          workspace: r.workspaceName,
          link: `${setup.app_url}${workspaceSettingsPath(d.workspaceId, "plugins")}`,
        });
        await sender
          .send({
            ...message,
            from: fromOf(setup),
            headers: {},
            // One email per person per disable, even if this runs twice.
            idempotencyKey: `plugin-disabled:${d.id}:${d.disabledAt}:${r.email}`,
          })
          .catch((error: unknown) =>
            console.error(
              "plugin disabled email failed",
              error instanceof Error ? error.name : "unknown",
            ),
          );
      }
    }
  } catch (error) {
    console.error("plugin disabled notice failed", error instanceof Error ? error.name : "unknown");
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
  await notifyDisabled(env, await recordOutcomes(env.DB, outcomes, clock().now()));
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
