/** Feature 006 User Story 3: the inbox API (FR-014–FR-019, FR-029, research R6). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { comment, deleteComment, editComment, mention } from "../support/comments";
import { addMember, call, callWith, json, req, type TestUser } from "../support/fixtures";
import { assign, notificationsOf, settle } from "../support/notifications";
import { changeEvents, createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Page {
  items: {
    id: string;
    kind: string;
    readAt: number | null;
    eventCount: number;
    actorIds: string[];
    events: { reason: string; commentDeleted?: true; sequence: number; changeEventId: string }[];
    moreEvents: number;
    excerpt: string | null;
    task: { ref: string; title: string };
    workspace: { id: string; name: string };
  }[];
  nextCursor: string | null;
  unreadCount: number;
  people: Record<string, { name: string }>;
  columns: Record<string, { name: string }>;
  multipleWorkspaces: boolean;
}

const inbox = async (who: TestUser, query = "") =>
  json<Page>(await call(req(`/api/me/notifications${query}`, { cookie: who.cookie })));
const count = async (who: TestUser) =>
  (
    await json<{ unreadCount: number }>(
      await call(req("/api/me/notifications/unread-count", { cookie: who.cookie })),
    )
  ).unreadCount;
const mark = (who: TestUser, id: string, action: "read" | "unread") =>
  call(req(`/api/me/notifications/${id}/${action}`, { method: "POST", cookie: who.cookie }));

async function setup() {
  const t = await team();
  const { project, columns } = await createProject(t);
  const a = await createTask(t, project.key, { title: "First task" });
  const b = await createTask(t, project.key, { title: "Second task" });
  await settle();
  return { t, a, b, key: project.key, columns };
}

describe("inbox", () => {
  it("lists notifications newest first with who, what, the task and an excerpt", async () => {
    const { t, a, b } = await setup();
    await comment(t, a.ref, `Please review ${mention(t.admin)}`);
    await assign(t, b.ref, [t.admin.id]);
    await comment(t, b.ref, "Started on it", t.member);
    await settle();
    const page = await inbox(t.admin);
    expect(page.items.map((i) => [i.task.ref, i.kind, i.events.map((e) => e.reason)])).toEqual([
      [b.ref, "update", ["comment"]],
      [b.ref, "direct", ["assigned"]],
      [a.ref, "direct", ["mention"]],
    ]);
    expect(page.items[2]?.excerpt).toContain("Please review");
    expect(page.items[2]?.actorIds).toEqual([t.member.id]);
    expect(page.people[t.member.id]?.name).toBe(t.member.name);
    expect(page.unreadCount).toBe(3);
    expect(page.multipleWorkspaces).toBe(false);
    expect(await count(t.admin)).toBe(3);
  });

  it("marks read and unread, filters unread, and marks all read", async () => {
    const { t, a, b } = await setup();
    await comment(t, a.ref, `One ${mention(t.admin)}`);
    await comment(t, b.ref, `Two ${mention(t.admin)}`);
    await settle();
    const [first, second] = (await inbox(t.admin)).items;
    const read = await json<{ notification: { readAt: number | null }; unreadCount: number }>(
      await mark(t.admin, first?.id as string, "read"),
    );
    expect(read.notification.readAt).toEqual(expect.any(Number));
    expect(read.unreadCount).toBe(1);
    expect((await inbox(t.admin, "?unread=1")).items.map((i) => i.id)).toEqual([second?.id]);
    expect(
      (await json<{ unreadCount: number }>(await mark(t.admin, first?.id as string, "unread")))
        .unreadCount,
    ).toBe(2);
    const all = await call(
      req("/api/me/notifications/read-all", { method: "POST", cookie: t.admin.cookie }),
    );
    expect(await json(all)).toEqual({ unreadCount: 0 });
    expect(await count(t.admin)).toBe(0);
    expect((await inbox(t.admin, "?unread=1")).items).toEqual([]);
  });

  it("marking unread doesn't reopen merging", async () => {
    const { t, a } = await setup();
    await comment(t, a.ref, `One ${mention(t.admin)}`);
    await settle();
    const [n] = (await inbox(t.admin)).items;
    await mark(t.admin, n?.id as string, "read");
    await mark(t.admin, n?.id as string, "unread");
    await comment(t, a.ref, `Two ${mention(t.admin)}`);
    await settle();
    expect((await inbox(t.admin)).items).toHaveLength(2);
  });

  it("shows a deleted comment as deleted, with none of its text", async () => {
    const { t, a } = await setup();
    const c = await comment(t, a.ref, `Secret plan ${mention(t.admin)}`);
    await settle();
    await deleteComment(t, c.id);
    const page = await inbox(t.admin);
    expect(page.items[0]?.events[0]?.commentDeleted).toBe(true);
    expect(page.items[0]?.excerpt).toBeNull();
    expect(JSON.stringify(page)).not.toContain("Secret plan");
  });

  it("pages with a cursor", async () => {
    const t = await team();
    const { project } = await createProject(t);
    for (let i = 0; i < 52; i++) {
      const task = await createTask(t, project.key, {
        title: `Task ${i}`,
        assigneeIds: [t.admin.id],
      });
      void task;
    }
    await settle();
    const first = await inbox(t.admin);
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = await inbox(
      t.admin,
      `?cursor=${encodeURIComponent(first.nextCursor as string)}`,
    );
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((i) => i.id)).size).toBe(52);
  });

  it("caps events at 20 and counts the rest", async () => {
    const { t, a } = await setup();
    for (let i = 0; i < 22; i++) await comment(t, a.ref, `Note ${i} ${mention(t.admin)}`);
    await settle();
    const [n] = (await inbox(t.admin)).items;
    expect(n?.events).toHaveLength(20);
    expect(n?.moreEvents).toBe(2);
    expect(n?.eventCount).toBe(22);
  });

  it("names the workspace when the person is in several", async () => {
    const { t, a } = await setup();
    const other = await team();
    await addMember(other.workspaceId, t.admin.id, "member");
    await comment(t, a.ref, `Hi ${mention(t.admin)}`);
    await settle();
    const page = await inbox(t.admin);
    expect(page.multipleWorkspaces).toBe(true);
    expect(page.items[0]?.workspace.id).toBe(t.workspaceId);
  });
});

describe("review fixes", () => {
  it("links a mention added by an edit to the comment, with its excerpt", async () => {
    const { t, a } = await setup();
    const c = await comment(t, a.ref, "First draft");
    await settle();
    expect((await editComment(t, c.id, `First draft, ${mention(t.admin)}`)).status).toBe(200);
    await settle();
    const [n] = (await inbox(t.admin)).items as (Page["items"][number] & {
      events: { target: { eventId: string }; changeEventId: string }[];
    })[];
    expect(n?.excerpt).toContain("First draft");
    const created = (await changeEvents(a.id)).find((e) => e.action === "comment.created");
    expect(created).toBeDefined();
    const ids = await env.DB.prepare(
      "select id from change_event where subject_id = ? and action = 'comment.created'",
    )
      .bind(a.id)
      .first<{ id: string }>();
    expect(n?.events[0]?.target.eventId).toBe(ids?.id);
    expect(n?.events[0]?.changeEventId).not.toBe(ids?.id);
  });

  it("reads a cursor it didn't make as the first page", async () => {
    const { t, a } = await setup();
    await comment(t, a.ref, `Hi ${mention(t.admin)}`);
    await settle();
    for (const cursor of ["W10=", "W3t9XQ==", "not-base64"]) {
      const res = await call(
        req(`/api/me/notifications?cursor=${cursor}`, { cookie: t.admin.cookie }),
      );
      expect(res.status, cursor).toBeLessThan(500);
    }
  });
});

describe("access (research R6)", () => {
  it("hides another person's notifications and refuses their IDs", async () => {
    const { t, a } = await setup();
    await comment(t, a.ref, `Hi ${mention(t.admin)}`);
    await settle();
    const [n] = (await inbox(t.admin)).items;
    expect((await inbox(t.viewer)).items).toEqual([]);
    expect((await mark(t.viewer, n?.id as string, "read")).status).toBe(404);
    expect((await mark(t.outsider, n?.id as string, "unread")).status).toBe(404);
    expect((await notificationsOf(t.admin.id))[0]?.read_at).toBeNull();
  });

  it("hides a workspace's notifications on removal and doesn't bring them back on rejoin", async () => {
    const { t, a } = await setup();
    await comment(t, a.ref, `Hi ${mention(t.viewer)}`);
    await settle();
    const [n] = (await inbox(t.viewer)).items;
    expect(n).toBeDefined();
    const removed = await call(
      req(`/api/workspaces/${t.workspaceId}/members/${t.viewer.id}`, {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect(removed.status).toBe(204);
    expect((await inbox(t.viewer)).items).toEqual([]);
    expect(await count(t.viewer)).toBe(0);
    expect((await mark(t.viewer, n?.id as string, "read")).status).toBe(404);
    await new Promise((r) => setTimeout(r, 5));
    await addMember(t.workspaceId, t.viewer.id, "viewer");
    expect((await inbox(t.viewer)).items).toEqual([]);
    // New ones after rejoining do show.
    await comment(t, a.ref, `Welcome back ${mention(t.viewer)}`);
    await settle();
    expect((await inbox(t.viewer)).items).toHaveLength(1);
  });
});

describe("budgets", () => {
  it("stays within the contract's budgets", async () => {
    const { t, a } = await setup();
    await comment(t, a.ref, `Hi ${mention(t.admin)}`);
    await settle();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.admin.cookie }));
    const page = await expectBudget(counter, 4, () =>
      run(req("/api/me/notifications", { cookie: t.admin.cookie })),
    );
    const id = (await json<Page>(page)).items[0]?.id as string;
    await expectBudget(counter, 4, () =>
      run(req("/api/me/notifications?unread=1", { cookie: t.admin.cookie })),
    );
    await expectBudget(counter, 3, () =>
      run(req("/api/me/notifications/unread-count", { cookie: t.admin.cookie })),
    );
    await expectBudget(counter, 3, () =>
      run(req(`/api/me/notifications/${id}/read`, { method: "POST", cookie: t.admin.cookie })),
    );
    await expectBudget(counter, 3, () =>
      run(req(`/api/me/notifications/${id}/unread`, { method: "POST", cookie: t.admin.cookie })),
    );
    await expectBudget(counter, 3, () =>
      run(req("/api/me/notifications/read-all", { method: "POST", cookie: t.admin.cookie })),
    );
  });
});
