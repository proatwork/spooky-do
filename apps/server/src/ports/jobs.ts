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
