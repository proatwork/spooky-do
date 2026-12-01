/**
 * Feature 008 User Story 3 (FR-013, FR-016, FR-018, FR-019, research R6, R7): replies one level
 * deep, the timeline's threads, reply notifications and their deep links.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { type ApiComment, comment, deleteComment, mention, postReply } from "../support/comments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { follow, notificationsOf, settle } from "../support/notifications";
import { changeEvents, createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Entry {
  id: string;
  sequence: number;
  kind: string;
  comment?: ApiComment;
  replies?: Entry[];
}

async function setting() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Threads" });
  return { t, project, task };
}

async function reply(t: Team, ref: string, parentId: string, body: string, as?: TestUser) {
  const res = await postReply(t, ref, parentId, body, as);
  expect(res.status, await res.clone().text()).toBe(201);
  return (await json<{ comment: ApiComment }>(res)).comment;
}

const timeline = async (t: Team, ref: string, query = "") =>
  json<{ items: Entry[]; people: Record<string, unknown> }>(
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/timeline${query}`, {
        cookie: t.viewer.cookie,
      }),
    ),
  );

const threadOf = (items: Entry[], commentId: string) =>
  items.find((i) => i.comment?.id === commentId);

describe("replies (US3 scenarios 1, 2, 5)", () => {
  it("puts replies under their comment, oldest first, and keeps them out of the paging", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "A question", t.admin);
    const first = await reply(t, task.ref, top.id, "An answer");
    const second = await reply(t, task.ref, first.id, "A reply to the reply", t.admin);
    expect(first.parentId).toBe(top.id);
    // A reply to a reply joins the same top-level comment.
    expect(second.parentId).toBe(top.id);

    const page = await timeline(t, task.ref);
    const comments = page.items.filter((i) => i.kind === "comment");
    expect(comments.map((c) => c.comment?.id)).toEqual([top.id]);
    const thread = threadOf(page.items, top.id);
    expect(thread?.replies?.map((r) => r.comment?.id)).toEqual([first.id, second.id]);
    expect(page.people).toHaveProperty(t.member.id);
  });

  it("refuses a parent that doesn't exist, is on another task or was deleted", async () => {
    const { t, project, task } = await setting();
    const other = await createTask(t, project.key, { title: "Other" });
    const elsewhere = await comment(t, other.ref, "Over there");
    expect((await postReply(t, task.ref, "nothing", "x")).status).toBe(404);
    expect((await postReply(t, task.ref, elsewhere.id, "x")).status).toBe(404);
    const gone = await comment(t, task.ref, "Soon gone");
    expect((await deleteComment(t, gone.id)).status).toBe(200);
    expect((await postReply(t, task.ref, gone.id, "x")).status).toBe(404);
  });

  it("keeps a deleted comment's placeholder at the head of its replies (FR-018)", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Remove me");
    const r = await reply(t, task.ref, top.id, "Still here", t.admin);
    expect((await deleteComment(t, top.id)).status).toBe(200);
    const thread = threadOf((await timeline(t, task.ref)).items, top.id);
    expect(thread?.comment?.deletedAt).toEqual(expect.any(Number));
    expect(thread?.replies?.map((x) => x.comment?.body)).toEqual(["Still here"]);
    expect(r.parentId).toBe(top.id);
  });

  it("reopens a resolved thread, and deletes a deleted comment's reactions", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Settled?");
    await env.DB.prepare("update comment set resolved_at = 1, resolved_by = ? where id = ?")
      .bind(t.admin.id, top.id)
      .run();
    await reply(t, task.ref, top.id, "Not quite");
    const thread = threadOf((await timeline(t, task.ref)).items, top.id);
    expect(thread?.comment?.resolved).toBeNull();

    await env.DB.prepare(
      "insert into comment_reaction (comment_id, user_id, emoji, workspace_id, created_at) values (?, ?, '👍', ?, 1)",
    )
      .bind(top.id, t.admin.id, t.workspaceId)
      .run();
    expect(threadOf((await timeline(t, task.ref)).items, top.id)?.comment?.reactions).toEqual([
      { emoji: "👍", userIds: [t.admin.id] },
    ]);
    expect((await deleteComment(t, top.id)).status).toBe(200);
    const left = await env.DB.prepare(
      "select count(*) as n from comment_reaction where comment_id = ?",
    )
      .bind(top.id)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  it("still lists a subtask's creation, whose change also names a parent", async () => {
    const { t, project, task } = await setting();
    const child = await createTask(t, project.key, { title: "Child", parent: task.ref });
    const page = await timeline(t, child.ref);
    expect(page.items.map((i) => (i as { action?: string }).action)).toContain("task.created");
  });

  it("records the thread and its author on the reply's change", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Top", t.admin);
    const r = await reply(t, task.ref, top.id, "Reply");
    const created = (await changeEvents(task.id))
      .filter((e) => e.action === "comment.created")
      .map((e) => JSON.parse(e.changes as string));
    expect(created.at(-1)).toEqual({
      commentId: r.id,
      mentionIds: [],
      parentId: top.id,
      parentAuthorId: t.admin.id,
    });
    expect(created[0]).toEqual({ commentId: top.id, mentionIds: [] });
  });
});

describe("reply notifications (US3 scenario 4, FR-019, research R7)", () => {
  it("tells the thread's author directly, even after they unfollowed", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Question", t.admin);
    expect((await follow(t, task.ref, false, t.admin)).status).toBe(200);
    await reply(t, task.ref, top.id, "Answer");
    await settle();
    const [n] = await notificationsOf(t.admin.id);
    expect(n?.reasons).toEqual(["reply"]);
  });

  it("doesn't tell the author about their own reply, and tells a mentioned author once", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Question", t.admin);
    await settle();
    await reply(t, task.ref, top.id, "Adding to it", t.admin);
    await settle();
    expect(await notificationsOf(t.admin.id)).toEqual([]);
    await reply(t, task.ref, top.id, `Over to ${mention(t.admin)}`);
    await settle();
    const [n] = await notificationsOf(t.admin.id);
    expect(n?.reasons).toEqual(["mention"]);
  });

  it("links to the reply, loading the timeline down to its thread", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Question", t.admin);
    for (let i = 0; i < 3; i++) await comment(t, task.ref, `Later ${i}`);
    const r = await reply(t, task.ref, top.id, "Answer");
    await settle();
    const page = await json<{
      items: { events: { target: { eventId: string; sequence: number } }[] }[];
    }>(await call(req("/api/me/notifications", { cookie: t.admin.cookie })));
    const target = page.items[0]?.events[0]?.target;
    const events = await env.DB.prepare(
      "select id, sequence, json_extract(changes, '$.commentId') as comment_id from change_event where subject_id = ? and action = 'comment.created'",
    )
      .bind(task.id)
      .all<{ id: string; sequence: number; comment_id: string }>();
    const ofComment = (id: string) => events.results.find((e) => e.comment_id === id);
    expect(target).toEqual({
      eventId: ofComment(r.id)?.id,
      sequence: ofComment(top.id)?.sequence,
    });
    const deep = await timeline(t, task.ref, `?through=${target?.sequence}`);
    const thread = threadOf(deep.items, top.id);
    expect(thread?.replies?.map((x) => x.id)).toContain(target?.eventId);
  });
});

describe("query budgets (spec Performance)", () => {
  it("posts a reply in 4 and reads a timeline page with replies in 5", async () => {
    const { t, task } = await setting();
    const top = await comment(t, task.ref, "Top");
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { body: "Reply", parentId: top.id },
        }),
      ),
    );
    expect(res.status).toBe(201);
    const page = await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(page.status).toBe(200);
  });
});
