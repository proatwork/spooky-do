/** Feature 004 test helpers: comments through the API, and their change records. */
import { env } from "cloudflare:workers";
import type { Insertable } from "kysely";
import { expect } from "vitest";
import type { ChangeEvent } from "../../src/db/types";
import { getDb } from "../../src/repositories/db";
import { call, json, req, type TestUser } from "./fixtures";
import type { Team } from "./projects";

export interface ApiComment {
  id: string;
  taskId: string;
  authorId: string;
  body: string | null;
  createdAt: number;
  editedAt: number | null;
  deletedAt: number | null;
  deletedBy: string | null;
  mentions: string[];
  attachmentIds: string[];
  parentId: string | null;
  resolved: { by: string; at: number } | null;
  reactions: { emoji: string; userIds: string[] }[];
}

/** Replies to a comment, as the reply box sends it (feature 008 FR-013). */
export function postReply(
  t: Team,
  ref: string,
  parentId: string,
  body: string,
  as: TestUser = t.member,
) {
  return call(
    req(commentsPath(t, ref), { method: "POST", cookie: as.cookie, body: { body, parentId } }),
  );
}

export const commentsPath = (t: Pick<Team, "workspaceId">, ref: string) =>
  `/api/workspaces/${t.workspaceId}/tasks/${ref}/comments`;
export const commentPath = (t: Pick<Team, "workspaceId">, id: string) =>
  `/api/workspaces/${t.workspaceId}/comments/${id}`;

export function postComment(t: Team, ref: string, body: unknown, as: TestUser = t.member) {
  return call(
    req(commentsPath(t, ref), { method: "POST", cookie: as.cookie, body: { body } as unknown }),
  );
}

export function editComment(t: Team, id: string, body: unknown, as: TestUser = t.member) {
  return call(req(commentPath(t, id), { method: "PATCH", cookie: as.cookie, body: { body } }));
}

export function deleteComment(t: Team, id: string, as: TestUser = t.member) {
  return call(req(commentPath(t, id), { method: "DELETE", cookie: as.cookie }));
}

/** Posts a comment and returns it, failing the test if it wasn't created. */
export async function comment(
  t: Team,
  ref: string,
  body: string,
  as: TestUser = t.member,
): Promise<ApiComment> {
  const res = await postComment(t, ref, body, as);
  expect(res.status, await res.clone().text()).toBe(201);
  return (await json<{ comment: ApiComment }>(res)).comment;
}

/** A mention token for a user, as the composer writes it. */
export const mention = (user: { id: string; name: string }) =>
  `@[${user.name}](mention:${user.id})`;

/** D1 binds at most 100 parameters per statement; a change_event row takes 11. */
const EVENTS_PER_INSERT = 9;

/** Inserts change records directly, in chunks, to build long histories quickly. */
export async function seedEvents(rows: Insertable<ChangeEvent>[]) {
  const db = getDb(env.DB);
  for (let i = 0; i < rows.length; i += EVENTS_PER_INSERT) {
    await db.k
      .insertInto("change_event")
      .values(rows.slice(i, i + EVENTS_PER_INSERT))
      .execute();
  }
}
