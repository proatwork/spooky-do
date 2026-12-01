/** Feature 003 web test fixtures: a workspace with one project and its board, served by mocks. */
import { type Handlers, json } from "../helpers";

export const WS = { id: "eng", name: "Engineering", role: "member", archived: false };
export const USER = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: false,
  mustChangePassword: false,
  appearance: { theme: "auto", accent: "blue" },
};
export const COLUMNS = [
  { id: "wfc_todo", name: "To Do", category: "todo", color: "neutral", icon: "circle" },
  {
    id: "wfc_in_progress",
    name: "In Progress",
    category: "in_progress",
    color: "neutral",
    icon: "circle-half",
  },
  { id: "wfc_done", name: "Done", category: "done", color: "neutral", icon: "circle-check" },
];
export const PROJECT = {
  id: "p1",
  key: "ONB",
  name: "Onboarding",
  description: null,
  templateId: "wft_starter",
  showSubtasksOnBoard: false,
  createdBy: "u1",
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  archivedBy: null,
  publicLink: false,
};

/** The template PROJECT follows (feature 009 "Project read"). */
export const PROJECT_TEMPLATE = { id: "wft_starter", name: "Starter", scope: "company" };

let seq = 0;
export function task(overrides: Record<string, unknown> = {}) {
  seq++;
  const number = (overrides.number as number) ?? seq;
  return {
    id: `t${number}`,
    ref: `ONB-${number}`,
    number,
    projectId: "p1",
    title: `Task ${number}`,
    columnId: "wfc_todo",
    statusCategory: "todo",
    rank: `a${number}`,
    priority: "none",
    dueDate: null,
    parentId: null,
    depth: 1,
    ancestors: [],
    progress: { done: 0, total: 0 },
    assignees: [],
    commentCount: 0,
    createdBy: "u1",
    createdAt: 1,
    updatedBy: "u1",
    updatedAt: 1,
    archivedAt: null,
    archivedBy: null,
    labelIds: [] as string[],
    ...overrides,
  };
}

/** An empty page of a timeline or activity (feature 004). */
export const EMPTY_TIMELINE = {
  items: [],
  nextCursor: null,
  people: {},
  tasks: {},
  columns: {},
};

/** A signed-in member (or `role`) with the ONB project and `tasks` spread over its columns. */
export function projectHandlers(
  tasks: ReturnType<typeof task>[],
  { role = "member", extra = {} }: { role?: string; extra?: Handlers } = {},
): Handlers {
  const workspace = { ...WS, role };
  const base = "/api/workspaces/eng/projects/ONB";
  return {
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () =>
      json({ user: { ...USER, lastWorkspaceId: "eng" }, session: { id: "s1" } }),
    "GET /api/me": () => json({ user: USER, workspaces: [workspace] }),
    "GET /api/workspaces/eng/projects": () => json([{ ...PROJECT, openTaskCount: tasks.length }]),
    [`GET ${base}`]: () =>
      json({
        project: PROJECT,
        columns: COLUMNS,
        movingColumns: [],
        template: PROJECT_TEMPLATE,
        taskCount: tasks.length,
      }),
    ...Object.fromEntries(
      COLUMNS.map((c) => [
        `GET ${base}/columns/${c.id}/tasks`,
        () => json({ items: tasks.filter((x) => x.columnId === c.id), nextCursor: null }),
      ]),
    ),
    // Each task's timeline and the project's activity start empty (feature 004).
    ...Object.fromEntries(
      tasks.map((x) => [
        `GET /api/workspaces/eng/tasks/${x.ref}/timeline`,
        () => json(EMPTY_TIMELINE),
      ]),
    ),
    [`GET ${base}/activity`]: () => json(EMPTY_TIMELINE),
    "GET /api/workspaces/eng/members": () =>
      json([
        {
          userId: "u1",
          name: "Ana Pop",
          email: "ana@example.com",
          image: null,
          position: null,
          role,
        },
        {
          userId: "u2",
          name: "Bo Li",
          email: "bo@example.com",
          image: null,
          position: null,
          role: "member",
        },
      ]),
    ...extra,
  };
}
