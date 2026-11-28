/** Feature 004 User Story 2: a task's timeline (FR-012–FR-016, contracts/http-api.md). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { comment, deleteComment, editComment, mention, seedEvents } from "../support/comments";
import { addMember, call, json, req, signedInUser, type TestUser } from "../support/fixtures";
import { createProject, createTask, type Team, team } from "../support/projects";

interface Entry {
  id: string;
  sequence: number;
  at: number;
  kind: "comment" | "change";
  action: string;
  actorId: string;
  via: string;
  changes: Record<string, unknown>;
  comment?: { id: string; body: string | null; editedAt: number | null; deletedAt: number | null };
}
interface Page {
  items: Entry[];
  nextCursor: string | null;
  people: Record<string, { id: string; name: string; image: string | null; inWorkspace: boolean }>;
  tasks: Record<string, { ref: string; title: string }>;
}

const timeline = async (
  t: Team,
  ref: string,
  query: Record<string, string> = {},
  as: TestUser = t.viewer,
) => {
  const qs = new URLSearchParams(query).toString();
  const res = await call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/timeline${qs ? `?${qs}` : ""}`, {
      cookie: as.cookie,
    }),
  );
  return { status: res.status, page: res.status === 200 ? await json<Page>(res) : null };
};

const send = (t: Team, method: string, path: string, body: unknown = {}, as = t.member) =>
  call(req(`/api/workspaces/${t.workspaceId}${path}`, { method, cookie: as.cookie, body }));

describe("a task's timeline", () => {
  it("lists changes and comments newest first, with the comment's current state", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Laptop" });
    const first = await comment(t, task.ref, "First");
    await send(t, "PATCH", `/tasks/${task.ref}`, { title: "Laptop order" });
    await send(t, "POST", `/tasks/${task.ref}/move`, {
      columnId: (columns[1] as { id: string }).id,
    });
    const second = await comment(t, task.ref, `Second, for ${mention(t.admin)}`);
    await editComment(t, first.id, "First, edited");
    await deleteComment(t, second.id);

    const { page } = await timeline(t, task.ref);
    expect(page?.items.map((e) => e.action)).toEqual([
      "comment.created",
      "task.moved",
      "task.updated",
      "comment.created",
      "task.created",
    ]);
    const [deleted, , , edited] = page?.items ?? [];
    expect(deleted).toMatchObject({
      kind: "comment",
      actorId: t.member.id,
      comment: { id: second.id, body: null, deletedAt: expect.any(Number) },
    });
    expect(edited?.comment).toMatchObject({ id: first.id, body: "First, edited" });
    expect(edited?.comment?.editedAt).toEqual(expect.any(Number));
    expect(page?.items[1]).toMatchObject({
      kind: "change",
      via: "app",
      changes: { columnId: (columns[1] as { id: string }).id, fromColumnId: columns[0]?.id },
    });
    const sequences = page?.items.map((e) => e.sequence) ?? [];
    expect(sequences).toEqual([...sequences].sort((a, b) => b - a));
    expect(page?.nextCursor).toBeNull();
  });

  it("pages by 50 with a cursor", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Busy" });
    // 60 more events, inserted directly to keep the test fast.
    await seedEvents(
      Array.from({ length: 60 }, (_, i) => ({
        id: `ev${String(i).padStart(30, "0")}`,
        workspace_id: t.workspaceId,
        project_id: project.id,
        subject_type: "task" as const,
        subject_id: task.id,
        sequence: i + 2,
        action: "task.updated",
        actor_id: t.member.id,
        via: "api" as const,
        changes: JSON.stringify({ priority: "high" }),
        created_at: Date.now() + i,
      })),
    );
    const one = await timeline(t, task.ref);
    expect(one.page?.items).toHaveLength(50);
    expect(one.page?.items[0]?.sequence).toBe(61);
    expect(one.page?.items[0]?.via).toBe("api");
    const two = await timeline(t, task.ref, { cursor: one.page?.nextCursor as string });
    expect(two.page?.items.map((e) => e.sequence)).toEqual(
      Array.from({ length: 11 }, (_, i) => 11 - i),
    );
    expect(two.page?.nextCursor).toBeNull();
  });

  it("shows only comments, placeholders included, with filter=comments", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Talk" });
    const a = await comment(t, task.ref, "A");
    await send(t, "PATCH", `/tasks/${task.ref}`, { priority: "high" });
    await comment(t, task.ref, "B");
    await deleteComment(t, a.id);
    const { page } = await timeline(t, task.ref, { filter: "comments" });
    expect(page?.items.map((e) => e.comment?.body)).toEqual(["B", null]);
    expect((await timeline(t, task.ref, { filter: "everything" })).status).toBe(422);
  });

  it("names every referenced person and task in the maps", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const parent = await createTask(t, project.key, { title: "Parent" });
    const task = await createTask(t, project.key, { title: "Child", parent: parent.ref });
    await send(t, "PUT", `/tasks/${task.ref}/assignees`, { userIds: [t.viewer.id, t.admin.id] });
    await send(t, "PUT", `/tasks/${task.ref}/assignees`, { userIds: [t.admin.id] }, t.admin);
    await send(t, "POST", `/tasks/${task.ref}/reparent`, { parent: null });
    await send(t, "POST", `/tasks/${task.ref}/reparent`, { parent: parent.ref });
    await comment(t, task.ref, `Ping ${mention(t.viewer)}`, t.admin);
    // The viewer leaves; the timeline still names them, marked as gone.
    await getDb(env.DB)
      .k.deleteFrom("member")
      .where("organizationId", "=", t.workspaceId)
      .where("userId", "=", t.viewer.id)
      .execute();

    const { page } = await timeline(t, task.ref, {}, t.member);
    expect(Object.keys(page?.people ?? {}).sort()).toEqual(
      [t.member.id, t.admin.id, t.viewer.id].sort(),
    );
    expect(page?.people[t.viewer.id]).toEqual({
      id: t.viewer.id,
      name: t.viewer.name,
      image: null,
      inWorkspace: false,
    });
    expect(page?.people[t.admin.id]?.inWorkspace).toBe(true);
    expect(page?.tasks).toEqual({ [parent.id]: { ref: parent.ref, title: "Parent" } });
  });

  it("names people who are only mentioned, current or gone", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Quiet" });
    const da = await signedInUser({ role: "deployment_admin" });
    const formerName = await signedInUser();
    await addMember(t.workspaceId, formerName.id, "member");
    await comment(t, task.ref, `Ask ${mention(da)} and ${mention(formerName)}`);
    await getDb(env.DB)
      .k.deleteFrom("member")
      .where("organizationId", "=", t.workspaceId)
      .where("userId", "=", formerName.id)
      .execute();
    const { page } = await timeline(t, task.ref);
    expect(page?.people[da.id]).toMatchObject({ name: da.name, inWorkspace: true });
    expect(page?.people[formerName.id]).toMatchObject({
      name: formerName.name,
      inWorkspace: false,
    });
  });

  it("stays readable while the task, its project or its workspace is archived", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Old" });
    await comment(t, task.ref, "Still here");
    await send(t, "POST", `/tasks/${task.ref}/archive`);
    expect(
      (await timeline(t, task.ref, { filter: "comments" })).page?.items[0]?.comment?.body,
    ).toBe("Still here");
    await send(t, "POST", `/projects/${project.key}/archive`, {}, t.admin);
    expect((await timeline(t, task.ref)).status).toBe(200);
    await getDb(env.DB)
      .k.updateTable("organization")
      .set({ archivedAt: Date.now() })
      .where("id", "=", t.workspaceId)
      .execute();
    expect(
      (await timeline(t, task.ref, { filter: "comments" })).page?.items[0]?.comment?.body,
    ).toBe("Still here");
    const act = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/activity`, {
        cookie: t.viewer.cookie,
      }),
    );
    expect(act.status).toBe(200);
  });

  it("pages comments only with a cursor", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Chatty" });
    for (let i = 0; i < 51; i++) {
      await comment(t, task.ref, `Comment ${i}`);
      if (i % 10 === 0) await send(t, "PATCH", `/tasks/${task.ref}`, { title: `Chatty ${i}` });
    }
    const one = await timeline(t, task.ref, { filter: "comments" });
    expect(one.page?.items).toHaveLength(50);
    const two = await timeline(t, task.ref, {
      filter: "comments",
      cursor: one.page?.nextCursor as string,
    });
    expect(two.page?.items.map((e) => e.comment?.body)).toEqual(["Comment 0"]);
    expect(two.page?.nextCursor).toBeNull();
    expect((await timeline(t, task.ref, { cursor: "garbage" })).status).toBe(200);
  });

  it("shows on a subtask that it was archived and restored with its parent", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const parent = await createTask(t, project.key, { title: "Parent" });
    const child = await createTask(t, project.key, { title: "Child", parent: parent.ref });
    await send(t, "POST", `/tasks/${parent.ref}/archive`);
    await send(t, "POST", `/tasks/${parent.ref}/restore`);
    const { page } = await timeline(t, child.ref);
    expect(page?.items.slice(0, 2)).toMatchObject([
      { action: "task.restored", changes: { archiveRootId: parent.id } },
      { action: "task.archived", changes: { archiveRootId: parent.id } },
    ]);
    expect(page?.tasks[parent.id]).toEqual({ ref: parent.ref, title: "Parent" });
  });

  it("leaves out reorders within a column, which aren't status changes", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const a = await createTask(t, project.key, { title: "A" });
    const b = await createTask(t, project.key, { title: "B" });
    await send(t, "POST", `/tasks/${b.ref}/move`, {
      columnId: columns[0]?.id,
      before: null,
      after: a.ref,
    });
    const { page } = await timeline(t, b.ref);
    expect(page?.items.map((e) => e.action)).toEqual(["task.created"]);
  });

  it("answers not-found outside the workspace", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Secret" });
    expect((await timeline(t, task.ref, {}, t.outsider)).status).toBe(404);
    expect((await timeline(t, "ZZ-1")).status).toBe(404);
    const other = await team();
    expect((await timeline(other, task.ref, {}, other.member)).status).toBe(404);
  });
});
