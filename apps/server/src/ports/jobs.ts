/**
 * Jobs port (constitution I): the only way business code reaches the outbox Queue. A wake-up
 * carries no event IDs; the consumer reads the outbox (feature 006 research R1).
 */
export interface OutboxMessage {
  kind: "drain";
}

export const DRAIN_MESSAGE: OutboxMessage = { kind: "drain" };

/** Asks the consumer to drain the outbox. Never throws: the cron sweep catches a lost wake-up. */
export async function wakeOutbox(queue: Queue<OutboxMessage>): Promise<void> {
  try {
    await queue.send(DRAIN_MESSAGE, { contentType: "json" });
  } catch (error) {
    console.error("outbox wake-up failed", String(error));
  }
}

/**
 * Feature 011 research R7, R8: `ppm-plugins` messages. Deliveries are rows, so a `deliver`
 * message only wakes the worker; a `run` names one claimed scheduled run.
 */
export type PluginJob = { kind: "deliver" } | { kind: "run"; runId: string };

/** Wakes the plugin delivery worker. Never throws: the minute cron catches a lost wake-up. */
export async function wakePlugins(queue: Queue<PluginJob>): Promise<void> {
  try {
    await queue.send({ kind: "deliver" }, { contentType: "json" });
  } catch (error) {
    console.error("plugin wake-up failed", String(error));
  }
}
