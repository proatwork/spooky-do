/**
 * Each person's digest settings (feature 007 data-model.md `user.digestFrequency`,
 * `user.timeZone`, `user.digestDueAt`; research R3; spec FR-009, FR-010, FR-012, FR-013).
 * The frequency and time zone arrive with the session, so reads and writes take one round trip.
 */
import { type DigestFrequency, nextDigestDue } from "@ppm/shared";
import { sql } from "kysely";
import { raw } from "./change-events";
import { getDb } from "./db";
import { SETUP_ID } from "./email-setup";

/** contracts/http-api.md "DigestSettings". */
export interface DigestSettings {
  frequency: DigestFrequency;
  timeZone: string | null;
  nextDigestAt: number | null;
  emailAvailable: boolean;
}

export interface DigestPreference {
  frequency: DigestFrequency;
  timeZone: string | null;
}

/** A time-zone change looks back this far, so it never skips the day's digest (spec US3 scenario 3). */
export const TIME_ZONE_LOOKBACK_MS = 24 * 60 * 60_000;

const viewSql = (userId: string) =>
  sql`select u."digestDueAt" as due_at,
      exists (select 1 from email_setup s where s.id = ${SETUP_ID} and s.enabled = 1) as email_on
    from "user" u where u.id = ${userId}`;

function toSettings(
  pref: DigestPreference,
  row: { due_at: number | null; email_on: number } | undefined,
  now: number,
): DigestSettings {
  const emailAvailable = Number(row?.email_on ?? 0) === 1;
  const due =
    row?.due_at ??
    (pref.frequency === "off" ? null : nextDigestDue(pref.frequency, pref.timeZone, now));
  return {
    frequency: pref.frequency,
    timeZone: pref.timeZone,
    // FR-012, FR-013: nothing is due while digests or email are off.
    nextDigestAt: emailAvailable && pref.frequency !== "off" ? due : null,
    emailAvailable,
  };
}

export async function getDigestSettings(
  d1: D1Database,
  userId: string,
  pref: DigestPreference,
  now: number,
): Promise<DigestSettings> {
  const db = getDb(d1);
  const [res] = await db.batch([raw(db, viewSql(userId))]);
  return toSettings(pref, res?.rows[0] as { due_at: number | null; email_on: number }, now);
}

/**
 * Saves the frequency or time zone and the next due time in the same write (research R3). A new
 * time zone looks back a day: if its 08:00 today hasn't been sent, the next scan sends it, and
 * the unique period key stops a second one (FR-022).
 */
export async function updateDigestSettings(
  d1: D1Database,
  userId: string,
  current: DigestPreference,
  patch: Partial<DigestPreference>,
  now: number,
): Promise<DigestSettings> {
  const next: DigestPreference = {
    frequency: patch.frequency ?? current.frequency,
    timeZone: patch.timeZone !== undefined ? patch.timeZone : current.timeZone,
  };
  const zoneChanged = patch.timeZone !== undefined && patch.timeZone !== current.timeZone;
  const after = zoneChanged && patch.frequency === undefined ? now - TIME_ZONE_LOOKBACK_MS : now;
  const dueAt = nextDigestDue(next.frequency, next.timeZone, after);
  const db = getDb(d1);
  const [, view] = await db.batch([
    db.k
      .updateTable("user")
      .set({ digestFrequency: next.frequency, timeZone: next.timeZone, digestDueAt: dueAt })
      .where("id", "=", userId),
    raw(db, viewSql(userId)),
  ]);
  return toSettings(next, view?.rows[0] as { due_at: number | null; email_on: number }, now);
}

/** Whether a person exists, for the unsubscribe page (FR-025). One query. */
export async function personExists(d1: D1Database, userId: string): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("user")
    .select("id")
    .where("id", "=", userId)
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * Turns a person's digests off from an unsubscribe link (data-model.md "Unsubscribe", FR-024).
 * False when there's no such person. One query.
 */
export async function unsubscribe(d1: D1Database, userId: string): Promise<boolean> {
  const db = getDb(d1);
  const [res] = await db.batch([
    db.k
      .updateTable("user")
      .set({ digestFrequency: "off", digestDueAt: null })
      .where("id", "=", userId)
      .returning("id"),
  ]);
  return (res?.rows.length ?? 0) > 0;
}
