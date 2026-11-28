/** Feature 003 test helpers: a workspace with people in each role, projects and tasks via the API. */
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  createWorkspace,
  json,
  req,
  signedInUser,
  type TestUser,
} from "./fixtures";

let keySeq = 0;

export interface Team {
  workspaceId: string;
  admin: TestUser;
  member: TestUser;
  viewer: TestUser;
  outsider: TestUser;
}

export async function team(): Promise<Team> {
  const w = await createWorkspace();
  const [admin, member, viewer, outsider] = await Promise.all([
    signedInUser(),
    signedInUser(),
    signedInUser(),
    signedInUser(),
  ]);
  await addMember(w.id, admin.id, "admin");
  await addMember(w.id, member.id, "member");
  await addMember(w.id, viewer.id, "viewer");
  return { workspaceId: w.id, admin, member, viewer, outsider };
}

/** A fresh, unique project key (2–6 capital letters or digits). */
export function nextKey(): string {
  keySeq++;
  return `P${keySeq.toString(36).toUpperCase()}`.slice(0, 6);
}

export interface ApiProject {
  id: string;
  key: string;
  name: string;
  showSubtasksOnBoard: boolean;
  archivedAt: number | null;
}
export interface ApiColumn {
  id: string;
  name: string;
  category: string;
}
export interface ApiTask {
  id: string;
  ref: string;
  number: number;
  title: string;
  columnId: string;
  statusCategory: string;
  rank: string;
  parentId: string | null;
  depth: number;
  ancestors: { ref: string }[];
  progress: { done: number; total: number };
  assignees: { userId: string; inWorkspace: boolean }[];
  priority: string;
  dueDate: string | null;
  description?: string;
  archivedAt: number | null;
}

export async function createProject(
  t: Team,
  as: TestUser = t.member,
  body: Record<string, unknown> = {},
): Promise<{ project: ApiProject; columns: ApiColumn[] }> {
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/projects`, {
      method: "POST",
      cookie: as.cookie,
      body: { name: "Onboarding", key: nextKey(), ...body },
    }),
  );
  expect(res.status, await res.clone().text()).toBe(201);
  return json(res);
}

/** Sets the project's board setting with `PATCH` (new projects show subtasks, feature 005 R13). */
export async function setShowSubtasksOnBoard(
  t: Team,
  key: string,
  showSubtasksOnBoard: boolean,
): Promise<void> {
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}`, {
      method: "PATCH",
      cookie: t.member.cookie,
      body: { showSubtasksOnBoard },
    }),
  );
  expect(res.status, await res.clone().text()).toBe(200);
}

export async function createTask(
  t: Team,
  key: string,
  body: Record<string, unknown>,
  as: TestUser = t.member,
): Promise<ApiTask> {
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}/tasks`, {
      method: "POST",
      cookie: as.cookie,
      body,
    }),
  );
  expect(res.status, await res.clone().text()).toBe(201);
  return (await json<{ task: ApiTask }>(res)).task;
}

export async function columnTasks(
  t: Team,
  key: string,
  columnId: string,
  as: TestUser = t.member,
): Promise<ApiTask[]> {
  const items: ApiTask[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}/columns/${columnId}/tasks${query}`, {
        cookie: as.cookie,
      }),
    );
    expect(res.status).toBe(200);
    const page = await json<{ items: ApiTask[]; nextCursor: string | null }>(res);
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

/** Change records for a subject, oldest first. */
export async function changeEvents(subjectId: string) {
  return getDb(env.DB)
    .k.selectFrom("change_event")
    .select(["action", "sequence", "actor_id", "via", "changes"])
    .where("subject_id", "=", subjectId)
    .orderBy("sequence")
    .execute();
}
