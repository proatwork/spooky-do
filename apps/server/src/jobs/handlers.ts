/**
 * The Worker's Queue consumer and Cron handler (feature 006 research R1, R9, R10). Kept out of
 * src/index.ts: the runtime accepts only handlers and classes as the entry module's exports.
 */

import { type OutboxMessage, wakeOutbox } from "../ports/jobs";
import { hasStaleUndelivered } from "../repositories/outbox";
import { drainOutbox } from "./outbox-drain";
import { runRetention } from "./retention";

/** Cron expressions in wrangler.jsonc (research R9). */
export const SWEEP_CRON = "* * * * *";
export const RETENTION_CRON = "17 3 * * *";
/** The sweep re-wakes the drain once an event has waited this long (research R1). */
export const SWEEP_AGE_MS = 30_000;

/** Outbox consumer: wake-ups are idempotent, so one drain serves the whole batch. */
export async function queue(batch: MessageBatch<OutboxMessage>, workerEnv: Env): Promise<void> {
  await drainOutbox(workerEnv);
  batch.ackAll();
}

export async function scheduled(controller: ScheduledController, workerEnv: Env): Promise<void> {
  if (controller.cron === RETENTION_CRON) {
    await runRetention(workerEnv);
    return;
  }
  // Cron only enqueues work (constitution I, IV).
  if (await hasStaleUndelivered(workerEnv.DB, SWEEP_AGE_MS)) await wakeOutbox(workerEnv.EVENTS);
}
