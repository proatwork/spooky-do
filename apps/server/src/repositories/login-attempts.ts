/**
 * Sign-in lockout per account and network address (spec FR-008, research R8, data-model.md
 * `login_attempt.email_lower`, `login_attempt.ip`, `login_attempt.failures`,
 * `login_attempt.window_started_at`, `login_attempt.locked_until`).
 */
import { sql } from "kysely";
import { getDb } from "./db";

/** FR-008: 5 failed attempts lock the account+address pair for 15 minutes. */
export const MAX_FAILURES = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
/** Failures are counted within this window; older rows are deleted on write. */
export const FAILURE_WINDOW_MS = LOCKOUT_MS;

export interface AttemptKey {
  emailLower: string;
  ip: string;
}

/** Milliseconds until the key unlocks, or 0 when it isn't locked. */
export async function lockedForMs(d1: D1Database, key: AttemptKey, now: number): Promise<number> {
  const row = await getDb(d1)
    .k.selectFrom("login_attempt")
    .select("locked_until")
    .where("email_lower", "=", key.emailLower)
    .where("ip", "=", key.ip)
    .executeTakeFirst();
  return row?.locked_until && row.locked_until > now ? row.locked_until - now : 0;
}

/**
 * Counts one failure atomically (one `INSERT … ON CONFLICT DO UPDATE`, no transaction needed),
 * starting a new window when the old one expired, and locks at MAX_FAILURES. Stale rows are
 * pruned in the same round trip.
 */
export async function recordFailure(d1: D1Database, key: AttemptKey, now: number): Promise<void> {
  const db = getDb(d1);
  const windowStart = now - FAILURE_WINDOW_MS;
  const expired = sql<boolean>`login_attempt.window_started_at < ${windowStart}`;
  const nextFailures = sql<number>`case when ${expired} then 1 else login_attempt.failures + 1 end`;
  await db.batch([
    db.k
      .insertInto("login_attempt")
      .values({
        email_lower: key.emailLower,
        ip: key.ip,
        failures: 1,
        window_started_at: now,
        locked_until: MAX_FAILURES <= 1 ? now + LOCKOUT_MS : null,
      })
      .onConflict((oc) =>
        oc.columns(["email_lower", "ip"]).doUpdateSet({
          failures: nextFailures,
          window_started_at: sql<number>`case when ${expired} then ${now} else login_attempt.window_started_at end`,
          locked_until: sql<
            number | null
          >`case when ${nextFailures} >= ${MAX_FAILURES} then ${now + LOCKOUT_MS} else login_attempt.locked_until end`,
        }),
      ),
    db.k
      .deleteFrom("login_attempt")
      .where("window_started_at", "<", windowStart)
      .where((eb) => eb.or([eb("locked_until", "is", null), eb("locked_until", "<", now)])),
  ]);
}

/** A successful sign-in clears the key. */
export async function clearAttempts(d1: D1Database, key: AttemptKey): Promise<void> {
  await getDb(d1)
    .k.deleteFrom("login_attempt")
    .where("email_lower", "=", key.emailLower)
    .where("ip", "=", key.ip)
    .execute();
}
