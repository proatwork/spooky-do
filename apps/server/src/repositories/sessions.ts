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
