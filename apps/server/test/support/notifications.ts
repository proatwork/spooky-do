/** Feature 006 test helpers: draining the outbox and reading notifications. */
import { env } from "cloudflare:workers";
import { drainOutbox } from "../../src/jobs/outbox-drain";
import { getDb } from "../../src/repositories/db";
import { call, json, req, type TestUser } from "./fixtures";
import type { Team } from "./projects";

/** Drains everything waiting, as the Queue consumer would (it may also be running; the claim makes that safe). */
export async function settle(): Promise<void> {
  await drainOutbox(env);
}

export interface StoredNotification {
  id: string;
  task_id: string;
  kind: string;
  event_count: number;
  read_at: number | null;
  reasons: string[];
}

/** A person's notifications, newest first, with their reasons in event order. */
export async function notificationsOf(userId: string): Promise<StoredNotification[]> {
  const db = getDb(env.DB);
  const rows = await db.k
    .selectFrom("notification")
    .select(["id", "task_id", "kind", "event_count", "read_at", "last_event_at"])
    .where("user_id", "=", userId)
    .orderBy("last_event_at", "desc")
    .orderBy("id", "desc")
    .execute();
  const out: StoredNotification[] = [];
  for (const r of rows) {
    const events = await db.k
      .selectFrom("notification_event")
      .select(["reason"])
      .where("notification_id", "=", r.id)
      .orderBy("at")
      .orderBy("reason")
      .execute();
    out.push({ ...r, reasons: events.map((e) => e.reason) });
  }
  return out;
}

export async function followState(taskId: string, userId: string): Promise<string | null> {
  const row = await getDb(env.DB)
    .k.selectFrom("task_follow")
    .select("state")
    .where("task_id", "=", taskId)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return row?.state ?? null;
}

export function assign(t: Team, ref: string, userIds: string[], as: TestUser = t.member) {
  return call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/assignees`, {
      method: "PUT",
      cookie: as.cookie,
      body: { userIds },
    }),
  );
}

export function moveTo(t: Team, ref: string, columnId: string, as: TestUser = t.member) {
  return call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/move`, {
      method: "POST",
      cookie: as.cookie,
      body: { columnId },
    }),
  );
}

export function patchTask(
  t: Team,
  ref: string,
  body: Record<string, unknown>,
  as: TestUser = t.member,
) {
  return call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}`, {
      method: "PATCH",
      cookie: as.cookie,
      body,
    }),
  );
}

export function follow(t: Team, ref: string, on: boolean, as: TestUser = t.member) {
  return call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/follow`, {
      method: on ? "PUT" : "DELETE",
      cookie: as.cookie,
    }),
  );
}

export { json };
