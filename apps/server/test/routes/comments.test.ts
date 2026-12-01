/**
 * Feature 004 User Story 1: comments on a task (FR-001–FR-007, FR-021, contracts/http-api.md).
 */
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { deleteComment as removeComment } from "../../src/repositories/comments";
import { getDb } from "../../src/repositories/db";
import {
  type ApiComment,
  comment,
  deleteComment,
  editComment,
  postComment,
} from "../support/comments";
import { addMember, call, json, req, signedInUser } from "../support/fixtures";
import {
  type ApiTask,
  changeEvents,
  columnTasks,
  createProject,
  createTask,
  team,
} from "../support/projects";

async function oneTask() {
  const t = await team();
  const { project, columns } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Prepare laptop" });
  return { t, project, columns, task };
}

const readTask = async (t: { workspaceId: string; member: { cookie: string } }, ref: string) =>
  (
    await json<{ task: ApiTask & { commentCount: number } }>(
      await call(req(`/api/workspaces/${t.workspaceId}/tasks/${ref}`, { cookie: t.member.cookie })),
    )
  ).task;

describe("posting a comment", () => {
  it("creates it with the contract's shape, trimmed, and counts it on the task", async () => {
    const { t, task } = await oneTask();
    const res = await postComment(t, task.ref.toLowerCase(), "  Ordered the **laptop** \n");
    expect(res.status).toBe(201);
    const body = await json<{ comment: ApiComment; task: { commentCount: number } }>(res);
    expect(body.comment).toEqual({
      id: expect.any(String),
      taskId: task.id,
      authorId: t.member.id,
      body: "Ordered the **laptop**",
      createdAt: expect.any(Number),
      editedAt: null,
      deletedAt: null,
      deletedBy: null,
      mentions: [],
      attachmentIds: [],
      parentId: null,
      resolved: null,
      reactions: [],
    });
    expect(body.task).toEqual({ commentCount: 1 });
    expect((await readTask(t, task.ref)).commentCount).toBe(1);
  });

  it("records comment.created in the same write, with no text", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Secret words");
    const events = await changeEvents(task.id);
    expect(events.map((e) => e.action)).toEqual(["task.created", "comment.created"]);
    const created = events[1];
    expect(created).toMatchObject({ actor_id: t.member.id, via: "app", sequence: 2 });
    expect(JSON.parse(created?.changes as string)).toEqual({ commentId: c.id, mentionIds: [] });
    expect(created?.changes).not.toContain("Secret");
  });

  it("lets Admins and deployment admins comment; refuses Viewers and outsiders", async () => {
    const { t, task } = await oneTask();
    expect((await postComment(t, task.ref, "From the admin", t.admin)).status).toBe(201);
    const da = await signedInUser({ role: "deployment_admin" });
    expect((await postComment(t, task.ref, "From the deployment admin", da)).status).toBe(201);
    const viewer = await postComment(t, task.ref, "From a viewer", t.viewer);
    expect(viewer.status).toBe(403);
    expect((await json(viewer)).code).toBe("FORBIDDEN");
    expect((await postComment(t, task.ref, "From outside", t.outsider)).status).toBe(404);
    expect((await postComment(t, "ZZ-404", "Nowhere")).status).toBe(404);
  });

  it("refuses empty and too-long text, saying why and how long", async () => {
    const { t, task } = await oneTask();
    for (const [text, reason, count] of [
      ["", "empty", 0],
      ["   \n ", "empty", 0],
      ["x".repeat(10_001), "tooLong", 10_001],
    ] as const) {
      const res = await postComment(t, task.ref, text);
      expect(res.status).toBe(422);
      const err = await json<{ code: string; details: unknown }>(res);
      expect(err.code).toBe("VALIDATION_FAILED");
      expect(err.details).toEqual({ reason, count });
    }
    expect((await postComment(t, task.ref, "x".repeat(10_000))).status).toBe(201);
    expect((await postComment(t, task.ref, 42)).status).toBe(422);
    expect(
      (await changeEvents(task.id)).filter((e) => e.action === "comment.created"),
    ).toHaveLength(1);
  });

  it("refuses archived tasks, projects and workspaces", async () => {
    const { t, project, task } = await oneTask();
    const child = await createTask(t, project.key, { title: "Child", parent: task.ref });
    const archive = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archive.status).toBe(200);
    for (const ref of [task.ref, child.ref]) {
      const res = await postComment(t, ref, "Too late");
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("TASK_ARCHIVED");
    }

    const other = await createTask(t, project.key, { title: "Other" });
    await getDb(env.DB)
      .k.updateTable("project")
      .set({ archived_at: Date.now(), archived_by: t.admin.id })
      .where("id", "=", project.id)
      .execute();
    const res = await postComment(t, other.ref, "Too late");
    expect((await json(res)).code).toBe("PROJECT_ARCHIVED");

    await getDb(env.DB)
      .k.updateTable("project")
      .set({ archived_at: null, archived_by: null })
      .where("id", "=", project.id)
      .execute();
    await getDb(env.DB)
      .k.updateTable("organization")
      .set({ archivedAt: Date.now() })
      .where("id", "=", t.workspaceId)
      .execute();
    const ws = await postComment(t, other.ref, "Too late");
    expect(ws.status).toBe(409);
    expect((await json(ws)).code).toBe("WORKSPACE_ARCHIVED");
  });
});

describe("editing a comment", () => {
  it("lets the author replace the text and marks it edited", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Odered the laptop");
    const res = await editComment(t, c.id, " Ordered the laptop ");
    expect(res.status).toBe(200);
    const edited = (await json<{ comment: ApiComment }>(res)).comment;
    expect(edited).toMatchObject({ id: c.id, body: "Ordered the laptop", deletedAt: null });
    expect(edited.editedAt).toEqual(expect.any(Number));
    const last = (await changeEvents(task.id)).at(-1);
    expect(last?.action).toBe("comment.edited");
    expect(JSON.parse(last?.changes as string)).toEqual({ commentId: c.id, addedMentionIds: [] });
  });

  it("writes nothing when the text didn't change", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Same");
    const res = await editComment(t, c.id, "Same ");
    expect(res.status).toBe(200);
    expect((await json<{ comment: ApiComment }>(res)).comment.editedAt).toBeNull();
    expect((await changeEvents(task.id)).at(-1)?.action).toBe("comment.created");
  });

  it("is the author's alone: not another Member's, nor an Admin's", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Mine");
    for (const who of [t.admin, t.viewer]) {
      const res = await editComment(t, c.id, "Theirs", who);
      expect(res.status, who.name).toBe(403);
    }
    const other = await signedInUser();
    await addMember(t.workspaceId, other.id, "member");
    expect((await editComment(t, c.id, "Theirs", other)).status).toBe(403);
    expect((await editComment(t, c.id, "Theirs", t.outsider)).status).toBe(404);
    expect((await editComment(t, "nope", "Theirs")).status).toBe(404);
    const da = await signedInUser({ role: "deployment_admin" });
    expect((await editComment(t, c.id, "Theirs", da)).status).toBe(403);
  });

  it("closes an author's own comment once they're only a Viewer", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Before the demotion");
    await getDb(env.DB)
      .k.updateTable("member")
      .set({ role: "viewer" })
      .where("organizationId", "=", t.workspaceId)
      .where("userId", "=", t.member.id)
      .execute();
    expect((await editComment(t, c.id, "After")).status).toBe(403);
    expect((await deleteComment(t, c.id)).status).toBe(403);
    expect((await readTask(t, task.ref)).commentCount).toBe(1);
  });

  it("refuses bad text, deleted comments and archived tasks", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Keep");
    const bad = await editComment(t, c.id, "  ");
    expect(await json(bad)).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { reason: "empty", count: 0 },
    });
    expect((await deleteComment(t, c.id)).status).toBe(200);
    const gone = await editComment(t, c.id, "Back from the dead");
    expect(gone.status).toBe(409);
    expect((await json(gone)).code).toBe("COMMENT_DELETED");

    const d = await comment(t, task.ref, "Before the archive");
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect((await json(await editComment(t, d.id, "After"))).code).toBe("TASK_ARCHIVED");
    expect((await json(await deleteComment(t, d.id))).code).toBe("TASK_ARCHIVED");
  });
});

describe("deleting a comment", () => {
  it("removes the text, keeps the placeholder, and counts it down", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Delete me");
    await comment(t, task.ref, "Keep me");
    const res = await deleteComment(t, c.id);
    expect(res.status).toBe(200);
    const body = await json<{ comment: ApiComment; task: { commentCount: number } }>(res);
    expect(body.comment).toMatchObject({
      id: c.id,
      authorId: t.member.id,
      createdAt: c.createdAt,
      body: null,
      deletedBy: t.member.id,
      mentions: [],
    });
    expect(body.comment.deletedAt).toEqual(expect.any(Number));
    expect(body.task).toEqual({ commentCount: 1 });
    const last = (await changeEvents(task.id)).at(-1);
    expect(last?.action).toBe("comment.deleted");
    expect(JSON.parse(last?.changes as string)).toEqual({ commentId: c.id, byAuthor: true });
  });

  it("lets workspace and deployment admins delete anyone's; nobody else", async () => {
    const { t, task } = await oneTask();
    const a = await comment(t, task.ref, "By the member");
    const b = await comment(t, task.ref, "Also by the member");
    const other = await signedInUser();
    await addMember(t.workspaceId, other.id, "member");
    expect((await deleteComment(t, a.id, other)).status).toBe(403);
    expect((await deleteComment(t, a.id, t.viewer)).status).toBe(403);
    expect((await deleteComment(t, a.id, t.outsider)).status).toBe(404);

    const byAdmin = await deleteComment(t, a.id, t.admin);
    expect(byAdmin.status).toBe(200);
    expect((await json<{ comment: ApiComment }>(byAdmin)).comment.deletedBy).toBe(t.admin.id);
    expect(JSON.parse((await changeEvents(task.id)).at(-1)?.changes as string)).toEqual({
      commentId: a.id,
      byAuthor: false,
    });
    const da = await signedInUser({ role: "deployment_admin" });
    expect((await deleteComment(t, b.id, da)).status).toBe(200);
    expect((await readTask(t, task.ref)).commentCount).toBe(0);
  });

  it("refuses a second delete, leaving the count alone", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Once");
    await deleteComment(t, c.id);
    const again = await deleteComment(t, c.id, t.admin);
    expect(again.status).toBe(409);
    expect((await json(again)).code).toBe("COMMENT_DELETED");
    expect((await readTask(t, task.ref)).commentCount).toBe(0);
    expect(
      (await changeEvents(task.id)).filter((e) => e.action === "comment.deleted"),
    ).toHaveLength(1);
  });

  it("counts a double-click delete once, even within one millisecond", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Once only");
    await comment(t, task.ref, "Keep");
    // Both requests read the comment as live before either writes, in the same millisecond.
    const scope = {
      kind: "member" as const,
      workspaceId: t.workspaceId,
      actor: {
        userId: t.member.id,
        name: t.member.name,
        email: t.member.email,
        isDeploymentAdmin: false,
      },
      role: "member" as const,
    };
    const db = getDb(env.DB);
    const batch = db.batch;
    let reads = 0;
    let release!: () => void;
    const bothRead = new Promise<void>((r) => {
      release = r;
    });
    db.batch = async (queries) => {
      if (++reads === 2) release();
      await bothRead;
      return batch(queries);
    };
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10_000);
    try {
      const results = await Promise.allSettled([
        removeComment(env.DB, scope, c.id, "app"),
        removeComment(env.DB, scope, c.id, "app"),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    } finally {
      now.mockRestore();
      (db as { batch: typeof batch }).batch = batch;
    }
    expect((await readTask(t, task.ref)).commentCount).toBe(1);
    expect(
      (await changeEvents(task.id)).filter((e) => e.action === "comment.deleted"),
    ).toHaveLength(1);
  });

  it("lets a removed author's comment stay, and Admins delete it", async () => {
    const { t, task } = await oneTask();
    const c = await comment(t, task.ref, "Before leaving");
    await getDb(env.DB)
      .k.deleteFrom("member")
      .where("organizationId", "=", t.workspaceId)
      .where("userId", "=", t.member.id)
      .execute();
    expect((await deleteComment(t, c.id, t.member)).status).toBe(404);
    expect((await deleteComment(t, c.id, t.admin)).status).toBe(200);
  });
});

describe("comment counts on cards and rows (FR-007)", () => {
  it("count live comments on the board and in the list", async () => {
    const { t, project, columns, task } = await oneTask();
    const ids = [];
    for (const text of ["One", "Two", "Three"]) ids.push((await comment(t, task.ref, text)).id);
    await deleteComment(t, ids[0] as string);
    const card = (await columnTasks(t, project.key, (columns[0] as { id: string }).id)).find(
      (x) => x.id === task.id,
    ) as ApiTask & { commentCount: number };
    expect(card.commentCount).toBe(2);
    const list = await json<{ items: (ApiTask & { commentCount: number })[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/tasks`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    expect(list.items.find((x) => x.id === task.id)?.commentCount).toBe(2);
  });
});
