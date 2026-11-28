/** Feature 004 User Story 4: a project's activity (FR-017–FR-019, research R9). */
import { describe, expect, it } from "vitest";
import { comment, deleteComment, editComment, mention, seedEvents } from "../support/comments";
import { call, json, req, type TestUser } from "../support/fixtures";
import { createProject, createTask, type Team, team } from "../support/projects";

interface Entry {
  id: string;
  at: number;
  action: string;
  kind: string;
  actorId: string;
  changes: Record<string, unknown>;
  task: { id: string; ref: string; title: string } | null;
  excerpt?: string;
  comment?: unknown;
}
interface Page {
  items: Entry[];
  nextCursor: string | null;
  people: Record<string, { name: string }>;
  tasks: Record<string, { ref: string; title: string }>;
}

const activity = async (
  t: Team,
  key: string,
  query: Record<string, string> = {},
  as: TestUser = t.viewer,
) => {
  const qs = new URLSearchParams(query).toString();
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/projects/${key}/activity${qs ? `?${qs}` : ""}`, {
      cookie: as.cookie,
    }),
  );
  return { status: res.status, page: res.status === 200 ? await json<Page>(res) : null };
};

const send = (t: Team, method: string, path: string, body: unknown = {}, as = t.member) =>
  call(req(`/api/workspaces/${t.workspaceId}${path}`, { method, cookie: as.cookie, body }));

describe("a project's activity", () => {
  it("lists changes and comments across tasks, newest first, naming each task", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const a = await createTask(t, project.key, { title: "Alpha" });
    const b = await createTask(t, project.key, { title: "Beta" });
    await comment(t, b.ref, `Looks good ${mention(t.admin)}`);
    await send(t, "PATCH", `/tasks/${a.ref}`, { priority: "high" });
    await send(t, "PATCH", `/projects/${project.key}`, { name: "Renamed" });

    const { page } = await activity(t, project.key);
    expect(page?.items.map((e) => [e.action, e.task?.ref ?? null])).toEqual([
      ["project.updated", null],
      ["task.updated", a.ref],
      ["comment.created", b.ref],
      ["task.created", b.ref],
      ["task.created", a.ref],
      ["project.created", null],
    ]);
    const c = page?.items[2];
    expect(c).toMatchObject({
      kind: "comment",
      task: { id: b.id, ref: b.ref, title: "Beta" },
      excerpt: `Looks good ${mention(t.admin)}`,
    });
    expect(c?.comment).toBeUndefined();
    expect(page?.people[t.admin.id]?.name).toBe(t.admin.name);
    expect(page?.people[t.member.id]?.name).toBe(t.member.name);
  });

  it("shows only the start of a long comment", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const a = await createTask(t, project.key, { title: "Alpha" });
    await comment(t, a.ref, `${"é".repeat(300)} tail`);
    const { page } = await activity(t, project.key, { filter: "comments" });
    expect(page?.items[0]?.excerpt).toBe("é".repeat(280));
  });

  it("leaves out deleted comments and per-subtask archive entries", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const parent = await createTask(t, project.key, { title: "Parent" });
    const child = await createTask(t, project.key, { title: "Child", parent: parent.ref });
    const gone = await comment(t, child.ref, "Never mind");
    await deleteComment(t, gone.id);
    await send(t, "POST", `/tasks/${parent.ref}/archive`);
    await send(t, "POST", `/tasks/${parent.ref}/restore`);
    const { page } = await activity(t, project.key);
    const actions = page?.items.map((e) => `${e.action} ${e.task?.ref ?? "-"}`);
    expect(actions).toEqual([
      `task.restored ${parent.ref}`,
      `task.archived ${parent.ref}`,
      `task.created ${child.ref}`,
      `task.created ${parent.ref}`,
      "project.created -",
    ]);
    expect(JSON.stringify(page)).not.toContain("Never mind");
    expect((await activity(t, project.key, { filter: "comments" })).page?.items).toEqual([]);
  });

  it("includes project-level changes: archive and restore", async () => {
    const t = await team();
    const { project } = await createProject(t);
    await send(t, "POST", `/projects/${project.key}/archive`, {}, t.admin);
    await send(t, "POST", `/projects/${project.key}/restore`, {}, t.admin);
    const { page } = await activity(t, project.key);
    expect(page?.items.map((e) => e.action)).toEqual([
      "project.restored",
      "project.archived",
      "project.created",
    ]);
  });

  it("pages by 50, newest first, with a cursor", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Busy" });
    const base = Date.now() + 1000;
    await seedEvents(
      Array.from({ length: 70 }, (_, i) => ({
        id: `ac${String(i).padStart(30, "0")}`,
        workspace_id: t.workspaceId,
        project_id: project.id,
        subject_type: "task" as const,
        subject_id: task.id,
        sequence: i + 2,
        action: "task.updated",
        actor_id: t.member.id,
        via: "app" as const,
        changes: JSON.stringify({ priority: "low" }),
        // One timestamp for all: only the id orders them, across the page boundary too.
        created_at: base,
      })),
    );
    const one = await activity(t, project.key);
    expect(one.page?.items).toHaveLength(50);
    const two = await activity(t, project.key, { cursor: one.page?.nextCursor as string });
    const all = [...(one.page?.items ?? []), ...(two.page?.items ?? [])];
    expect(all).toHaveLength(72);
    expect(new Set(all.map((e) => e.id)).size).toBe(72);
    const keys = all.map((e) => [e.at, e.id] as const);
    const sorted = [...keys].sort((x, y) => y[0] - x[0] || (y[1] > x[1] ? 1 : -1));
    expect(keys).toEqual(sorted);
    expect(two.page?.nextCursor).toBeNull();
    // A cursor that isn't one starts from the top instead of failing.
    expect((await activity(t, project.key, { cursor: "garbage" })).page?.items).toHaveLength(50);
  });

  it("pages comments only, and never lists edits", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const a = await createTask(t, project.key, { title: "Alpha" });
    const first = await comment(t, a.ref, "Comment 0");
    for (let i = 1; i < 52; i++) await comment(t, a.ref, `Comment ${i}`);
    await editComment(t, first.id, "Comment 0, edited");
    const one = await activity(t, project.key, { filter: "comments" });
    expect(one.page?.items).toHaveLength(50);
    const two = await activity(t, project.key, {
      filter: "comments",
      cursor: one.page?.nextCursor as string,
    });
    const all = [...(one.page?.items ?? []), ...(two.page?.items ?? [])];
    expect(all.map((e) => e.action)).toEqual(Array(52).fill("comment.created"));
    expect(all.at(-1)?.excerpt).toBe("Comment 0, edited");
    const everything = await activity(t, project.key);
    expect(everything.page?.items.some((e) => e.action === "comment.edited")).toBe(false);
  });

  it("answers not-found for outsiders and unknown projects", async () => {
    const t = await team();
    const { project } = await createProject(t);
    expect((await activity(t, project.key, {}, t.outsider)).status).toBe(404);
    expect((await activity(t, "NOPE")).status).toBe(404);
  });
});
