/**
 * The delivery log (feature 007 data-model.md `email_delivery.kind`, `email_delivery.status`,
 * `email_delivery.attempts`, `email_delivery.error`; spec FR-030–FR-032): pages for Admin → Email
 * and the 30-day cleanup. The digest job writes the rows (jobs/digests.ts).
 */
import {
  DELIVERY_PAGE_SIZE,
  DELIVERY_RETENTION_MS,
  type DeliveryKind,
  type DeliveryStatus,
  type EmailProvider,
} from "@ppm/shared";
import { type AuditCursor, decodeAuditCursor, encodeAuditCursor } from "./audit";
import { getDb } from "./db";
import { RETENTION_CHUNK, RETENTION_MAX_CHUNKS } from "./notifications";

/** contracts/http-api.md "Delivery". */
export interface DeliveryView {
  id: string;
  recipient: string;
  kind: DeliveryKind;
  status: DeliveryStatus;
  attempts: number;
  provider: EmailProvider | null;
  providerMessageId: string | null;
  error: string | null;
  entryCount: number | null;
  createdAt: number;
  updatedAt: number;
}

/** The same opaque `(time, id)` cursor as the audit log. */
export const decodeDeliveryCursor = decodeAuditCursor;

/** Newest first, optionally one status, 50 a page (FR-031). One query. */
export async function listDeliveries(
  d1: D1Database,
  opts: { status?: DeliveryStatus | undefined; cursor?: AuditCursor | null },
): Promise<{ items: DeliveryView[]; nextCursor: string | null }> {
  let q = getDb(d1)
    .k.selectFrom("email_delivery")
    .selectAll()
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(DELIVERY_PAGE_SIZE + 1);
  if (opts.status) q = q.where("status", "=", opts.status);
  if (opts.cursor) {
    const { at, id } = opts.cursor;
    q = q.where((eb) => eb(eb.refTuple("created_at", "id"), "<", eb.tuple(at, id)));
  }
  const rows = await q.execute();
  const page = rows.slice(0, DELIVERY_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((r) => ({
      id: r.id,
      recipient: r.recipient,
      kind: r.kind,
      status: r.status,
      attempts: r.attempts,
      provider: r.provider,
      providerMessageId: r.provider_message_id,
      error: r.error,
      entryCount: r.entry_count,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
    nextCursor:
      rows.length > DELIVERY_PAGE_SIZE && last
        ? encodeAuditCursor({ at: last.created_at, id: last.id })
        : null,
  };
}

/** Deletes log entries older than 30 days in 006's retention chunks (FR-032). Returns how many went. */
export async function purgeOldDeliveries(d1: D1Database, now: number): Promise<number> {
  const cutoff = now - DELIVERY_RETENTION_MS;
  let total = 0;
  for (let i = 0; i < RETENTION_MAX_CHUNKS; i++) {
    const { meta } = await d1
      .prepare(
        "delete from email_delivery where id in (select id from email_delivery where created_at < ? limit ?)",
      )
      .bind(cutoff, RETENTION_CHUNK)
      .run();
    total += meta.changes;
    if (meta.changes < RETENTION_CHUNK) break;
  }
  return total;
}
