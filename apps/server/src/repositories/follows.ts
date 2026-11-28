/**
 * Following a task by hand (feature 006 research R11, spec FR-002, FR-031). One batch: the change
 * event only when the state actually changes, the upsert, and a read-back that tells whether the
 * task exists in this workspace (budget 3 with the session and access checks).
 */
import type { ChangeVia } from "@ppm/shared";
import { sql } from "kysely";
import { AppError } from "../http/errors";
import { changeEventsForTasks, raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

export async function setFollowing(
  d1: D1Database,
  scope: WorkspaceScope,
  ref: { key: string; number: number },
  following: boolean,
  via: ChangeVia,
): Promise<boolean> {
  const db = getDb(d1);
  const state = following ? "following" : "unfollowed";
  const userId = scope.actor.userId;
  const now = Date.now();
  const task = sql`from task d join project p on p.id = d.project_id
    where d.workspace_id = ${scope.workspaceId} and p.key = ${ref.key} and d.number = ${ref.number}`;
  const unchanged = sql`exists (select 1 from task_follow f where f.task_id = d.id
    and f.user_id = ${userId} and f.state = ${state})`;
  // Never following and asking to unfollow is still recorded: it stops automatic following.
  const results = await db.batch([
    changeEventsForTasks(
      db,
      {
        workspaceId: scope.workspaceId,
        action: following ? "task.followed" : "task.unfollowed",
        actorId: userId,
        via,
        changes: {},
        at: now,
      },
      sql`${task} and not ${unchanged}`,
    ),
    raw(
      db,
      sql`insert into task_follow (task_id, user_id, workspace_id, state, created_at, updated_at)
        select d.id, ${userId}, d.workspace_id, ${state}, ${now}, ${now} ${task}
        on conflict (task_id, user_id) do update set state = excluded.state,
          updated_at = excluded.updated_at
        where task_follow.state != excluded.state`,
    ),
    raw(db, sql`select d.id ${task}`),
  ]);
  if ((results[2]?.rows.length ?? 0) === 0) throw new AppError("NOT_FOUND");
  return following;
}
