/**
 * Reading and changing notifications (feature 006 contracts/http-api.md). Every read is scoped to
 * the recipient and filtered by membership (research R6): leaving a workspace hides its
 * notifications at once, and rejoining doesn't bring back the ones from before.
 */
import { type SqlBool, sql } from "kysely";
import { getDb } from "./db";

/**
 * The membership filter for a notification aliased `n` (research R6). `member.createdAt` is an ISO
 * string written by better-auth; notifications are epoch milliseconds.
 */
export const VISIBLE = sql<SqlBool>`exists (select 1 from member m
  where m."organizationId" = n.workspace_id and m."userId" = n.user_id
    and n.created_at >= cast(unixepoch(m."createdAt", 'subsec') * 1000 as integer))`;

/** Unread counts for several people at once (the drain's pushes). */
export async function unreadCounts(d1: D1Database, userIds: readonly string[]) {
  const counts = new Map<string, number>(userIds.map((u) => [u, 0]));
  if (userIds.length === 0) return counts;
  const rows = await getDb(d1)
    .k.selectFrom("notification as n")
    .select(["n.user_id", (eb) => eb.fn.countAll<number>().as("unread")])
    .where("n.read_at", "is", null)
    .where(
      "n.user_id",
      "in",
      sql<string>`(select value from json_each(${JSON.stringify(userIds)}))`,
    )
    .where(VISIBLE)
    .groupBy("n.user_id")
    .execute();
  for (const r of rows) counts.set(r.user_id, Number(r.unread));
  return counts;
}

/** Rows deleted per retention statement, and the most statements per run (research R10). */
export const RETENTION_CHUNK = 500;
export const RETENTION_MAX_CHUNKS = 50;

/**
 * Deletes notifications last updated before `before`, read or not (spec FR-028), and follows of
 * people no longer in the task's workspace. Bounded per run; the next day's run continues.
 */
export async function purgeExpired(
  d1: D1Database,
  before: number,
): Promise<{ notifications: number; follows: number }> {
  const db = getDb(d1);
  let notifications = 0;
  for (let i = 0; i < RETENTION_MAX_CHUNKS; i++) {
    const chunk = sql`(select id from notification where last_event_at < ${before}
      limit ${RETENTION_CHUNK})`;
    const [, deleted] = await db.batch([
      {
        compile: () =>
          sql`delete from notification_event where notification_id in ${chunk}`.compile(db.k),
      },
      { compile: () => sql`delete from notification where id in ${chunk}`.compile(db.k) },
    ]);
    const n = deleted?.changes ?? 0;
    notifications += n;
    if (n < RETENTION_CHUNK) break;
  }
  const [gone] = await db.batch([
    {
      compile: () =>
        sql`delete from task_follow where not exists (select 1 from member m
          where m."organizationId" = task_follow.workspace_id
            and m."userId" = task_follow.user_id)`.compile(db.k),
    },
  ]);
  return { notifications, follows: gone?.changes ?? 0 };
}
