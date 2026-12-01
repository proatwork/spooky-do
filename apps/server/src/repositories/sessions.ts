/** Sessions (better-auth `session`). Ending sessions is how deactivation and resets take effect. */
import { getDb } from "./db";

/** D1 allows 100 bound parameters per query (constitution II); stay well under it. */
export const IN_LIST_CHUNK = 90;

/** Ends every session of the given users. Returns how many sessions ended, per user. */
export async function endAllSessions(
  d1: D1Database,
  userIds: readonly string[],
): Promise<Map<string, number>> {
  const db = getDb(d1);
  const ended = new Map<string, number>();
  for (let i = 0; i < userIds.length; i += IN_LIST_CHUNK) {
    const chunk = userIds.slice(i, i + IN_LIST_CHUNK);
    const rows = await db.k
      .deleteFrom("session")
      .where("userId", "in", chunk)
      .returning("userId")
      .execute();
    for (const r of rows) ended.set(r.userId, (ended.get(r.userId) ?? 0) + 1);
  }
  return ended;
}

export async function countActiveSessions(
  d1: D1Database,
  userId: string,
  now: number,
): Promise<number> {
  const row = await getDb(d1)
    .k.selectFrom("session")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("userId", "=", userId)
    .where("expiresAt", ">", new Date(now).toISOString())
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

/** How long a lockout counter stays after its window started (feature 015 R9). */
export const LOGIN_ATTEMPT_KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * Feature 015 R9: deletes expired sessions and verification codes, and lockout counters whose
 * window started over a day ago and that aren't locking anyone out now. better-auth stores dates
 * as ISO text, which sorts like time.
 */
export async function purgeExpiredAuth(
  d1: D1Database,
  now: number,
): Promise<{ sessions: number; verifications: number; loginAttempts: number }> {
  const db = getDb(d1);
  const iso = new Date(now).toISOString();
  const [sessions, verifications, loginAttempts] = await Promise.all([
    db.k.deleteFrom("session").where("expiresAt", "<", iso).executeTakeFirst(),
    db.k.deleteFrom("verification").where("expiresAt", "<", iso).executeTakeFirst(),
    db.k
      .deleteFrom("login_attempt")
      .where("window_started_at", "<", now - LOGIN_ATTEMPT_KEEP_MS)
      .where((eb) => eb.or([eb("locked_until", "is", null), eb("locked_until", "<", now)]))
      .executeTakeFirst(),
  ]);
  return {
    sessions: Number(sessions.numDeletedRows),
    verifications: Number(verifications.numDeletedRows),
    loginAttempts: Number(loginAttempts.numDeletedRows),
  };
}
