/**
 * The Worker's Queue consumers and Cron handler (feature 006 research R1, R9, R10; feature 007
 * research R5). Kept out of src/index.ts: the runtime accepts only handlers and classes as the
 * entry module's exports.
 */

import { DIGEST_SCAN_EVERY_MINUTES } from "@ppm/shared";
import { clock } from "../ports/clock";
import { type OutboxMessage, type PluginJob, wakeOutbox } from "../ports/jobs";
import { failPending } from "../repositories/digests";
import { hasStaleUndelivered } from "../repositories/outbox";
import {
  BACKUP_QUEUE_NAME,
  type BackupJob,
  backupBatch,
  backupRetention,
  beginBackup,
} from "./backups";
import { type EmailJob, scanDigests, sendDigest } from "./digests";
import { drainOutbox } from "./outbox-drain";
import { pluginBatch, pluginCron } from "./plugins";
import { runRetention } from "./retention";
import { sweepMoves, type WorkflowJob, workflowBatch } from "./workflow";

/** Cron expressions in wrangler.jsonc (research R9). */
export const SWEEP_CRON = "* * * * *";
export const RETENTION_CRON = "17 3 * * *";
/** The sweep re-wakes the drain once an event has waited this long (research R1). */
export const SWEEP_AGE_MS = 30_000;
/** The email queue's name in wrangler.jsonc; every other batch is the outbox's. */
export const EMAIL_QUEUE_NAME = "ppm-email";
/** Feature 009: the workflow queue's name in wrangler.jsonc (research R5). */
export const WORKFLOW_QUEUE_NAME = "ppm-workflow";
/** The wait before retrying a message that failed for a reason other than the provider's. */
export const EMAIL_ERROR_RETRY_S = 60;
/** Cloudflare Queues' longest retry delay; a provider's longer `Retry-After` is cut to it. */
export const QUEUE_MAX_DELAY_S = 43_200;
/**
 * `max_retries` of `ppm-email` in wrangler.jsonc: above the provider's 5 attempts, so the last
 * delivery is the job's own and can record the failure instead of going to the DLQ silently.
 */
export const EMAIL_QUEUE_MAX_RETRIES = 10;
/** The log's reason when a send keeps failing for a reason that isn't the provider's. */
export const INTERNAL_SEND_ERROR =
  "The digest couldn't be built or recorded. Check the Worker's logs.";

/** Feature 011: the plugin queue's name in wrangler.jsonc (research R7). */
export const PLUGIN_QUEUE_NAME = "ppm-plugins";

export type QueueMessage = OutboxMessage | EmailJob | WorkflowJob | PluginJob | BackupJob;

export async function queue(batch: MessageBatch<QueueMessage>, workerEnv: Env): Promise<void> {
  if (batch.queue === EMAIL_QUEUE_NAME) {
    await emailBatch(batch as MessageBatch<EmailJob>, workerEnv);
    return;
  }
  if (batch.queue === WORKFLOW_QUEUE_NAME) {
    // A failure retries the message; moves are idempotent (research R5).
    await workflowBatch(batch as MessageBatch<WorkflowJob>, workerEnv, () => clock().now());
    return;
  }
  if (batch.queue === PLUGIN_QUEUE_NAME) {
    await pluginBatch(batch as MessageBatch<PluginJob>, workerEnv);
    return;
  }
  if (batch.queue === BACKUP_QUEUE_NAME) {
    await backupBatch(batch as MessageBatch<BackupJob>, workerEnv);
    return;
  }
  // Outbox consumer: wake-ups are idempotent, so one drain serves the whole batch.
  await drainOutbox(workerEnv);
  batch.ackAll();
}

/**
 * Each email message is acked or retried on its own and the batch never throws: one failure
 * must not resend the batch's other emails (research R5).
 */
async function emailBatch(batch: MessageBatch<EmailJob>, workerEnv: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      const job = message.body;
      if (job.kind === "scan") {
        await scanDigests(workerEnv, clock().now());
        message.ack();
        continue;
      }
      const outcome = await sendDigest(workerEnv, job.deliveryId, clock().now());
      if ("retryAfterS" in outcome) {
        message.retry({ delaySeconds: Math.min(outcome.retryAfterS, QUEUE_MAX_DELAY_S) });
      } else message.ack();
    } catch (error) {
      // No addresses or contents in logs (FR-034): the error's name only.
      console.error("email job failed", error instanceof Error ? error.name : "unknown");
      const job = message.body;
      if (job.kind === "send" && message.attempts > EMAIL_QUEUE_MAX_RETRIES) {
        await failPending(workerEnv.DB, job.deliveryId, INTERNAL_SEND_ERROR, clock().now()).catch(
          () => {},
        );
        message.ack();
      } else message.retry({ delaySeconds: EMAIL_ERROR_RETRY_S });
    }
  }
}

export async function scheduled(controller: ScheduledController, workerEnv: Env): Promise<void> {
  if (controller.cron === RETENTION_CRON) {
    // Feature 015 FR-001, FR-005: retention, the backups' own retention, then tonight's backup.
    // A failing cleanup mustn't stop the backup (it would go unnoticed for two days).
    const cleanups = await Promise.allSettled([
      runRetention(workerEnv),
      backupRetention(workerEnv, clock().now()),
    ]);
    await beginBackup(workerEnv, "schedule");
    const failed = cleanups.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
    return;
  }
  // Cron only enqueues work (constitution I, IV).
  if (await hasStaleUndelivered(workerEnv.DB, SWEEP_AGE_MS)) await wakeOutbox(workerEnv.EVENTS);
  // Independent jobs: one failing mustn't skip the other's minute (review finding).
  const results = await Promise.allSettled([
    sweepMoves(workerEnv, controller.scheduledTime),
    pluginCron(workerEnv, controller.scheduledTime),
  ]);
  if (new Date(controller.scheduledTime).getUTCMinutes() % DIGEST_SCAN_EVERY_MINUTES === 0) {
    await workerEnv.EMAIL_QUEUE.send({ kind: "scan" } satisfies EmailJob);
  }
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}
