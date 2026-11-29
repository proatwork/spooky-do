/**
 * Digest jobs on the `ppm-email` queue (feature 007 research R4, R5, R7):
 *
 * - **scan** claims up to 100 people whose 08:00 has come, advances their next due time, and
 *   enqueues one send each; it re-enqueues itself while more are due. Nothing is claimed while
 *   email is off, but due times still advance, so no backlog goes out later (FR-012).
 * - **send** builds the digest at that moment and sends it. Empty, email off, or the person
 *   unsubscribed or left: the pending row is dropped. Temporary failures retry with growing
 *   waits; permanent ones and the fifth attempt fail (FR-028, FR-029).
 */
import {
  DIGEST_SCAN_CLAIM_LIMIT,
  EMAIL_MAX_ATTEMPTS,
  EMAIL_RETRY_DELAYS_S,
  nextDigestDue,
  periodFor,
  periodKey,
  reasonsFor,
} from "@ppm/shared";
import { renderDigest } from "../email/digest";
import { fromOf, senderForSetup } from "../email/sender";
import { readConfig } from "../env";
import { newId } from "../lib/ids";
import { unsubscribeToken } from "../lib/unsubscribe-token";
import { EmailSendError } from "../ports/email";
import {
  advanceAndClaim,
  type Claim,
  type DuePerson,
  digestEntries,
  dropPending,
  duePeople,
  markRun,
  recordAttempt,
  releaseClaims,
  sendContext,
} from "../repositories/digests";
import { getSetup } from "../repositories/email-setup";
import { peopleAndColumns } from "../repositories/notifications";

export type EmailJob = { kind: "scan" } | { kind: "send"; deliveryId: string };

const DAY_MS = 24 * 60 * 60_000;

function periodLengthMs(frequency: "daily" | "weekly"): number {
  return frequency === "weekly" ? 7 * DAY_MS : DAY_MS;
}

/** The digest scan (research R4, R5). Returns how many sends it enqueued. */
export async function scanDigests(env: Env, now: number): Promise<number> {
  const setup = await getSetup(env.DB);
  if (!setup) return 0;
  const due = await duePeople(env.DB, now);
  const batch = due.slice(0, DIGEST_SCAN_CLAIM_LIMIT);
  if (batch.length === 0) {
    await markRun(env.DB, now);
    return 0;
  }
  const advances: { person: DuePerson; nextDueAt: number | null }[] = [];
  const claims: Claim[] = [];
  for (const person of batch) {
    advances.push({ person, nextDueAt: nextDigestDue(person.frequency, person.timeZone, now) });
    // Not scheduled yet: schedule without sending (research R3). Off, deactivated or in no
    // workspace: move on without a digest (FR-012, FR-023). Overdue by more than a period (scans
    // stopped, or email was only now set up): no backlog goes out (spec Edge Cases).
    if (person.dueAt === null || person.skip || setup.enabled !== 1) continue;
    if (now - person.dueAt > periodLengthMs(person.frequency)) continue;
    claims.push({
      deliveryId: newId(),
      person,
      periodKey: periodKey(person.frequency, person.dueAt, person.timeZone),
      period: periodFor(person.frequency, person.dueAt, person.timeZone),
    });
  }
  const claimed = await advanceAndClaim(env.DB, advances, claims, now);
  if (claimed.length > 0) {
    try {
      await env.EMAIL_QUEUE.sendBatch(
        claimed.map((deliveryId) => ({ body: { kind: "send", deliveryId } satisfies EmailJob })),
      );
    } catch (error) {
      // Nothing was queued: put the claims back so the retried scan makes them again.
      const next = new Map(advances.map((a) => [a.person.id, a.nextDueAt]));
      await releaseClaims(
        env.DB,
        claims
          .filter((c) => claimed.includes(c.deliveryId))
          .map((c) => ({
            deliveryId: c.deliveryId,
            userId: c.person.id,
            dueAt: c.person.dueAt as number,
            nextDueAt: next.get(c.person.id) ?? null,
          })),
      );
      throw error;
    }
  }
  if (due.length > DIGEST_SCAN_CLAIM_LIMIT) {
    await env.EMAIL_QUEUE.send({ kind: "scan" } satisfies EmailJob);
  }
  return claimed.length;
}

export type SendOutcome =
  | { done: "sent" | "failed" | "dropped" | "skipped" }
  | { retryAfterS: number };

/** Builds and sends one digest (research R7). Never throws for a provider failure. */
export async function sendDigest(env: Env, deliveryId: string, now: number): Promise<SendOutcome> {
  const { delivery, person, setup } = await sendContext(env.DB, deliveryId);
  // Already sent or failed (queues deliver at least once), or gone.
  if (!delivery || !person || delivery.status !== "pending") return { done: "skipped" };
  if (setup?.enabled !== 1 || person.skip || person.frequency === "off") {
    await dropPending(env.DB, deliveryId);
    return { done: "dropped" };
  }
  if (!setup) return { done: "dropped" };
  const offReasons = person.emailOff.flatMap(reasonsFor);
  const { items, total } = await digestEntries(env.DB, {
    userId: person.id,
    start: delivery.periodStart,
    end: delivery.periodEnd,
    offReasons,
  });
  if (items.length === 0) {
    await dropPending(env.DB, deliveryId);
    return { done: "dropped" };
  }
  const { people, columns } = await peopleAndColumns(env.DB, items);
  const config = readConfig(env as unknown as Record<string, unknown>);
  const token = await unsubscribeToken(config.authSecret, person.id);
  // The frequency of this period, even if the person changed it since (research R4).
  const frequency = delivery.periodKey.startsWith("weekly:") ? "weekly" : "daily";
  const email = renderDigest({
    appName: config.appName,
    appUrl: setup.app_url,
    frequency,
    items,
    total,
    people,
    columns,
    unsubscribeUrl: `${setup.app_url}/unsubscribe/${token}`,
  });
  const attempts = delivery.attempts + 1;
  const base = { attempts, provider: setup.provider, recipient: person.email };
  try {
    const sender = await senderForSetup(setup, config.secretsKey, env.EMAIL_API_BASE_URL);
    const { messageId } = await sender.send({
      to: person.email,
      from: fromOf(setup),
      ...email,
      headers: {
        // RFC 8058 one-click: mail apps POST here without opening a page (FR-024).
        "List-Unsubscribe": `<${setup.app_url}/api/unsubscribe/${token}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      idempotencyKey: deliveryId,
    });
    await recordAttempt(
      env.DB,
      deliveryId,
      { ...base, status: "sent", provider_message_id: messageId, error: null, entry_count: total },
      now,
    );
    return { done: "sent" };
  } catch (e) {
    if (!(e instanceof EmailSendError)) throw e;
    const last = e.permanent || attempts >= EMAIL_MAX_ATTEMPTS;
    await recordAttempt(
      env.DB,
      deliveryId,
      { ...base, status: last ? "failed" : "pending", error: e.reason, entry_count: total },
      now,
    );
    if (last) return { done: "failed" };
    const fallback = EMAIL_RETRY_DELAYS_S[attempts - 1] ?? EMAIL_RETRY_DELAYS_S.at(-1);
    return { retryAfterS: e.retryAfterS ?? (fallback as number) };
  }
}
