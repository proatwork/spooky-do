/**
 * Digests in the database (feature 007 research R3, R4, R7): who is due, the claim that makes a
 * period's digest happen once (FR-022), what a send needs, and the entries — 006's inbox rows,
 * filtered to the period, unread, and the person's email types (FR-015).
 */
import {
  DIGEST_MAX_ENTRIES,
  DIGEST_SCAN_CLAIM_LIMIT,
  type DigestFrequency,
  type EmailSettingType,
  MAX_DELIVERY_ERROR_LENGTH,
} from "@ppm/shared";
import { sql } from "kysely";
import type { DB } from "../db/types";
import { raw } from "./change-events";
import { getDb } from "./db";
import { SETUP_ID, type SetupRow } from "./email-setup";
import {
  type InboxNotification,
  type InboxRow,
  NOTIFICATION_COLUMNS,
  NOTIFICATION_JOINS,
  toInbox,
  VISIBLE,
} from "./notifications";

// ---------------------------------------------------------------------------------------------
// The scan

export interface DuePerson {
  id: string;
  email: string;
  frequency: Exclude<DigestFrequency, "off">;
  timeZone: string | null;
  /** Null: not scheduled yet (research R3). */
  dueAt: number | null;
  /** Deactivated, or in no workspace: no digest (FR-023). */
  skip: boolean;
}

/**
 * People with digests on whose time has come, or who have no time yet; one more than the claim
 * limit, so the scan knows whether to continue. One indexed query (research R3).
 */
export async function duePeople(d1: D1Database, now: number): Promise<DuePerson[]> {
  const db = getDb(d1);
  const [res] = await db.batch([
    raw(
      db,
      sql`select u.id, u.email, u."digestFrequency" as frequency, u."timeZone" as time_zone,
          u."digestDueAt" as due_at,
          (u.banned = 1 or not exists (select 1 from member m where m."userId" = u.id)) as skip
        from "user" u
        where u."digestFrequency" <> 'off' and (u."digestDueAt" is null or u."digestDueAt" <= ${now})
        order by u."digestDueAt"
        limit ${DIGEST_SCAN_CLAIM_LIMIT + 1}`,
    ),
  ]);
  return ((res?.rows ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    email: r.email as string,
    frequency: r.frequency as DuePerson["frequency"],
    timeZone: (r.time_zone as string | null) ?? null,
    dueAt: (r.due_at as number | null) ?? null,
    skip: Number(r.skip) === 1,
  }));
}

export interface Claim {
  deliveryId: string;
  person: DuePerson;
  periodKey: string;
  period: { start: number; end: number };
}

/**
 * Advances everyone's due time and claims a pending delivery for each digest to send, in one
 * batch. The unique `(user_id, period_key)` makes a repeated or concurrent scan claim nothing
 * (FR-022); the due-time guards on both the claim and the advance keep a settings save made in
 * between from being overwritten or doubled. Returns the IDs of the deliveries this call claimed.
 */
export async function advanceAndClaim(
  d1: D1Database,
  advances: readonly { person: DuePerson; nextDueAt: number | null }[],
  claims: readonly Claim[],
  now: number,
): Promise<string[]> {
  if (advances.length === 0 && claims.length === 0) return [];
  const db = getDb(d1);
  const statements = [
    // Only while the person's due time is still the one the scan read: a settings save in
    // between moved it, and the next scan handles the new schedule instead.
    ...claims.map((c) =>
      raw(
        db,
        sql`insert into email_delivery (id, user_id, recipient, kind, period_key, period_start,
            period_end, status, attempts, created_at, updated_at)
          select ${c.deliveryId}, ${c.person.id}, ${c.person.email}, 'digest', ${c.periodKey},
            ${c.period.start}, ${c.period.end}, 'pending', 0, ${now}, ${now}
          where exists (select 1 from "user" u where u.id = ${c.person.id}
            and u."digestDueAt" = ${c.person.dueAt})
          on conflict do nothing
          returning id`,
      ),
    ),
    ...advances.map(({ person, nextDueAt }) =>
      db.k
        .updateTable("user")
        .set({ digestDueAt: nextDueAt })
        .where("id", "=", person.id)
        .where((eb) =>
          person.dueAt === null
            ? eb("digestDueAt", "is", null)
            : eb("digestDueAt", "=", person.dueAt),
        ),
    ),
    db.k.updateTable("email_setup").set({ last_run_at: now }).where("id", "=", SETUP_ID),
  ];
  const results = await db.batch(statements);
  return results
    .slice(0, claims.length)
    .flatMap((r) => (r.rows[0]?.id ? [r.rows[0].id as string] : []));
}

/**
 * Undoes claims whose sends couldn't be enqueued: drops the pending rows and puts the due times
 * back, so the retried scan claims them again instead of losing the period's digests.
 */
export async function releaseClaims(
  d1: D1Database,
  claims: readonly {
    deliveryId: string;
    userId: string;
    dueAt: number;
    nextDueAt: number | null;
  }[],
): Promise<void> {
  if (claims.length === 0) return;
  const db = getDb(d1);
  await db.batch(
    claims.flatMap((c) => [
      db.k
        .deleteFrom("email_delivery")
        .where("id", "=", c.deliveryId)
        .where("status", "=", "pending")
        .where("attempts", "=", 0),
      db.k
        .updateTable("user")
        .set({ digestDueAt: c.dueAt })
        .where("id", "=", c.userId)
        .where((eb) =>
          c.nextDueAt === null
            ? eb("digestDueAt", "is", null)
            : eb("digestDueAt", "=", c.nextDueAt),
        ),
    ]),
  );
}

/** Marks a scan that claimed nothing, so Admin → Email shows the run (FR-033). */
export async function markRun(d1: D1Database, now: number): Promise<void> {
  await getDb(d1)
    .k.updateTable("email_setup")
    .set({ last_run_at: now })
    .where("id", "=", SETUP_ID)
    .execute();
}

// ---------------------------------------------------------------------------------------------
// The send

export interface SendContext {
  delivery: {
    id: string;
    status: "pending" | "sent" | "failed";
    attempts: number;
    periodStart: number;
    periodEnd: number;
    periodKey: string;
  } | null;
  person: {
    id: string;
    name: string;
    email: string;
    frequency: DigestFrequency;
    /** Deactivated, or in no workspace (FR-023). */
    skip: boolean;
    emailOff: EmailSettingType[];
  } | null;
  setup: SetupRow | null;
}

/** Everything one send needs, read in one batch: the delivery, its person, and the setup. */
export async function sendContext(d1: D1Database, deliveryId: string): Promise<SendContext> {
  const db = getDb(d1);
  const [delivery, setup] = await db.batch([
    raw(
      db,
      sql`select d.id, d.status, d.attempts, d.period_start, d.period_end, d.period_key,
          u.id as user_id, u.name, u.email, u."digestFrequency" as frequency,
          (u.banned = 1 or not exists (select 1 from member m where m."userId" = u.id)) as skip,
          (select json_group_array(s.type) from notification_email_setting s
            where s.user_id = u.id) as email_off
        from email_delivery d join "user" u on u.id = d.user_id
        where d.id = ${deliveryId} and d.kind = 'digest'`,
    ),
    db.k.selectFrom("email_setup").selectAll().where("id", "=", SETUP_ID),
  ]);
  const r = delivery?.rows[0];
  if (!r) return { delivery: null, person: null, setup: (setup?.rows[0] as SetupRow) ?? null };
  return {
    delivery: {
      id: r.id as string,
      status: r.status as "pending",
      attempts: Number(r.attempts),
      periodStart: Number(r.period_start),
      periodEnd: Number(r.period_end),
      periodKey: r.period_key as string,
    },
    person: {
      id: r.user_id as string,
      name: r.name as string,
      email: r.email as string,
      frequency: r.frequency as DigestFrequency,
      skip: Number(r.skip) === 1,
      emailOff: JSON.parse((r.email_off as string) ?? "[]") as EmailSettingType[],
    },
    setup: (setup?.rows[0] as SetupRow | undefined) ?? null,
  };
}

/**
 * The digest's entries (FR-015–FR-018): the person's notifications updated in the period, unread,
 * visible under 006's membership filter, with at least one covered change of a type they get by
 * email. The newest 50, and how many there are in all. One query; never changes read state.
 */
export async function digestEntries(
  d1: D1Database,
  opts: { userId: string; start: number; end: number; offReasons: readonly string[] },
): Promise<{ items: InboxNotification[]; total: number }> {
  const db = getDb(d1);
  const [res] = await db.batch([
    raw(
      db,
      sql`select ${NOTIFICATION_COLUMNS}, count(*) over () as total_matching
        ${NOTIFICATION_JOINS}
        where n.user_id = ${opts.userId} and ${VISIBLE} and n.read_at is null
          and n.last_event_at >= ${opts.start} and n.last_event_at < ${opts.end}
          and exists (select 1 from notification_event x where x.notification_id = n.id
            and x.reason not in (select value from json_each(${JSON.stringify(opts.offReasons)})))
        order by n.last_event_at desc, n.id desc
        limit ${DIGEST_MAX_ENTRIES}`,
    ),
  ]);
  const rows = (res?.rows ?? []) as unknown as (InboxRow & { total_matching: number })[];
  return { items: rows.map(toInbox), total: rows[0] ? Number(rows[0].total_matching) : 0 };
}

type DeliveryUpdate = Partial<
  Pick<
    DB["email_delivery"],
    "status" | "provider_message_id" | "error" | "entry_count" | "recipient"
  >
> & { status: "sent" | "failed" | "pending"; attempts: number; provider: "resend" | "postmark" };

/** Records an attempt's outcome; only a pending row changes (at-least-once delivery, FR-022). */
export async function recordAttempt(
  d1: D1Database,
  deliveryId: string,
  update: DeliveryUpdate,
  now: number,
): Promise<void> {
  const error =
    typeof update.error === "string" ? update.error.slice(0, MAX_DELIVERY_ERROR_LENGTH) : null;
  await getDb(d1)
    .k.updateTable("email_delivery")
    .set({ ...update, error, updated_at: now })
    .where("id", "=", deliveryId)
    .where("status", "=", "pending")
    .execute();
}

/**
 * Fails a pending digest whose job kept failing outside the provider (a database error, say),
 * so the log shows it instead of a row pending forever (FR-030).
 */
export async function failPending(
  d1: D1Database,
  deliveryId: string,
  reason: string,
  now: number,
): Promise<void> {
  await getDb(d1)
    .k.updateTable("email_delivery")
    .set({ status: "failed", error: reason.slice(0, MAX_DELIVERY_ERROR_LENGTH), updated_at: now })
    .where("id", "=", deliveryId)
    .where("status", "=", "pending")
    .execute();
}

/**
 * Drops a pending digest that won't be sent (empty, email off, the person unsubscribed or left):
 * it isn't a failure, so it leaves no log entry (spec Edge Cases).
 */
export async function dropPending(d1: D1Database, deliveryId: string): Promise<void> {
  await getDb(d1)
    .k.deleteFrom("email_delivery")
    .where("id", "=", deliveryId)
    .where("status", "=", "pending")
    .execute();
}
