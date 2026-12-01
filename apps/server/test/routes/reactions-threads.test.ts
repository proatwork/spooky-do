/**
 * Feature 008 User Stories 5 and 6 (FR-015, FR-016): reactions from the six, and resolving and
 * reopening threads. Reactions notify nobody and leave no change; resolving is a hidden change,
 * and a reply reopens the thread.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { type ApiComment, comment, deleteComment, postReply } from "../support/comments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { notificationsOf, settle } from "../support/notifications";
import { changeEvents, createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function setting() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Threads" });
  return { t, project, task };
}

const reactionPath = (t: Team, id: string, emoji: string) =>
  `/api/workspaces/${t.workspaceId}/comments/${id}/reactions/${encodeURIComponent(emoji)}`;
const react = (t: Team, id: string, emoji: string, on = true, as: TestUser = t.member) =>
  call(req(reactionPath(t, id, emoji), { method: on ? "PUT" : "DELETE", cookie: as.cookie }));
const resolve = (t: Team, id: string, on = true, as: TestUser = t.member) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/comments/${id}/resolved`, {
      method: on ? "PUT" : "DELETE",
      cookie: as.cookie,
    }),
  );

type Reactions = { emoji: string; userIds: string[] }[];

describe("reactions (US5)", () => {
  it("adds one with a count, removes it when chosen again, and lists who reacted", async () => {
    const { t, task } = await setting();
    const c = await comment(t, task.ref, "Thanks for the fix", t.admin);
    const first = await react(t, c.id, "👍");
    expect(first.status).toBe(200);
    expect((await json<{ reactions: Reactions }>(first)).reactions).toEqual([
      { emoji: "👍", userIds: [t.member.id] },
    ]);
    // Repeating it changes nothing.
    await react(t, c.id, "👍");
    const both = await json<{ reactions: Reactions }>(await react(t, c.id, "👍", true, t.admin));
    expect(both.reactions).toEqual([{ emoji: "👍", userIds: [t.admin.id, t.member.id].sort() }]);
    await react(t, c.id, "❤️");
    const off = await json<{ reactions: Reactions }>(await react(t, c.id, "👍", false));
    expect(off.reactions).toEqual([
      { emoji: "👍", userIds: [t.admin.id] },
      { emoji: "❤️", userIds: [t.member.id] },
    ]);
  });

  it("takes only the six, and only from Members and Admins", async () => {
    const { t, task } = await setting();
    const c = await comment(t, task.ref, "Hi");
    expect((await react(t, c.id, "🍕")).status).toBe(422);
    expect((await react(t, c.id, "👍", true, t.viewer)).status).toBe(403);
    expect((await react(t, c.id, "👍", true, t.outsider)).status).toBe(404);
    expect((await react(t, "nothing", "👍")).status).toBe(404);
  });

  it("notifies nobody and changes no activity (scenario 3)", async () => {
    const { t, task } = await setting();
    const c = await comment(t, task.ref, "Hi", t.admin);
    await settle();
    const before = (await changeEvents(task.id)).length;
    await react(t, c.id, "🎉");
    await settle();
    expect((await changeEvents(task.id)).length).toBe(before);
    expect(await notificationsOf(t.admin.id)).toEqual([]);
  });

  it("is refused on deleted comments and archived tasks", async () => {
    const { t, task } = await setting();
    const gone = await comment(t, task.ref, "Bye");
    await deleteComment(t, gone.id);
    expect((await json<{ code: string }>(await react(t, gone.id, "👀"))).code).toBe(
      "COMMENT_DELETED",
    );
    const c = await comment(t, task.ref, "Hi");
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    expect((await json<{ code: string }>(await react(t, c.id, "👀"))).code).toBe("TASK_ARCHIVED");
  });
});

describe("resolving a thread (US6)", () => {
  it("resolves and reopens with hidden changes, by any Member or Admin", async () => {
    const { t, task } = await setting();
    const c = await comment(t, task.ref, "Is the button fixed?", t.admin);
    const res = await resolve(t, c.id);
    expect(res.status).toBe(200);
    const { comment: resolved } = await json<{ comment: ApiComment }>(res);
    expect(resolved.resolved).toEqual({ by: t.member.id, at: expect.any(Number) });
    // Resolving again changes nothing.
    await resolve(t, c.id, true, t.admin);
    const reopened = await json<{ comment: ApiComment }>(await resolve(t, c.id, false, t.admin));
    expect(reopened.comment.resolved).toBeNull();
    const actions = (await changeEvents(task.id)).map((e) => e.action);
    expect(actions.filter((a) => a === "comment.resolved")).toHaveLength(1);
    expect(actions.filter((a) => a === "comment.reopened")).toHaveLength(1);
    // Hidden: the timeline doesn't list them.
    const page = await json<{ items: { action: string }[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    expect(page.items.map((i) => i.action)).not.toContain("comment.resolved");
    expect((await resolve(t, c.id, true, t.viewer)).status).toBe(403);
  });

  it("refuses a reply, and a new reply reopens the thread (scenario 3)", async () => {
    const { t, task } = await setting();
    const c = await comment(t, task.ref, "Question");
    const r = (
      await json<{ comment: ApiComment }>(await postReply(t, task.ref, c.id, "Answer", t.admin))
    ).comment;
    expect((await resolve(t, r.id)).status).toBe(422);
    await resolve(t, c.id);
    await postReply(t, task.ref, c.id, "Actually, one more thing");
    const row = await env.DB.prepare("select resolved_at, resolved_by from comment where id = ?")
      .bind(c.id)
      .first<{ resolved_at: number | null; resolved_by: string | null }>();
    expect(row).toEqual({ resolved_at: null, resolved_by: null });
  });
});

describe("names on the timeline (US5 scenario 2, US6 scenario 1)", () => {
  it("lists who resolved a thread and who reacted among the page's people", async () => {
    const { t, task } = await setting();
    // The member writes the comment; the admin reacts and resolves, which lists no entry of
    // theirs, so only the reaction and the thread state can bring their name onto the page.
    const c = await comment(t, task.ref, "Settled?");
    await react(t, c.id, "👍", true, t.admin);
    await resolve(t, c.id, true, t.admin);
    const page = await json<{ people: Record<string, { name: string }> }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    expect(page.people[t.admin.id]?.name).toBe(t.admin.name);
  });
});

describe("query budgets (spec Performance)", () => {
  it("reacts and resolves in 3", async () => {
    const { t, task } = await setting();
    const c = await comment(t, task.ref, "Budget");
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    for (const method of ["PUT", "DELETE"]) {
      const res = await expectBudget(counter, 3, () =>
        run(req(reactionPath(t, c.id, "👍"), { method, cookie: t.member.cookie })),
      );
      expect(res.status).toBe(200);
      const thread = await expectBudget(counter, 3, () =>
        run(
          req(`/api/workspaces/${t.workspaceId}/comments/${c.id}/resolved`, {
            method,
            cookie: t.member.cookie,
          }),
        ),
      );
      expect(thread.status).toBe(200);
    }
  });
});
