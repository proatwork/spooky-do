/**
 * Feature 010 User Stories 1, 3, 4: `GET /api/search` (spec FR-003–FR-019; contracts "Search").
 * Free text by prefix with ranking and highlights, comments behind the toggle, every filter with
 * negation and "any of", explanations, the task-number jump, archived tasks, paging, isolation
 * and index freshness after every write path.
 */

import { env } from "cloudflare:workers";
import { SEARCH_PAGE_SIZE } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { comment, deleteComment, editComment } from "../support/comments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { assign, moveTo, patchTask } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Segment {
  text: string;
  match: boolean;
}
interface Result {
  task: { ref: string; title: string; archivedAt: number | null };
  workspace: { id: string };
  project: { key: string };
  ancestors: { ref: string }[];
  title: Segment[];
  excerpt: Segment[] | null;
  comment: {
    id: string;
    excerpt: Segment[];
    eventId: string | null;
    sequence: number | null;
  } | null;
}
interface Page {
  items: Result[];
  nextCursor: string | null;
  total: number;
  problems: { code: string; raw: string }[];
  jump: { ref: string; workspaceId: string } | null;
}

async function search(as: TestUser, params: Record<string, string>): Promise<Page> {
  const res = await call(req(`/api/search?${new URLSearchParams(params)}`, { cookie: as.cookie }));
  expect(res.status, await res.clone().text()).toBe(200);
  return json<Page>(res);
}

const titles = (page: Page) => page.items.map((i) => i.task.title).sort();

async function setup() {
  const t = await team();
  const { project, columns } = await createProject(t);
  return { t, project, columns };
}

describe("free text", () => {
  it("matches words by prefix in titles and descriptions, title matches first, highlighted", async () => {
    const { t, project } = await setup();
    await createTask(t, project.key, { title: "Order paper", description: "Laptop stand too" });
    await createTask(t, project.key, { title: "Laptop setup for Ana" });
    await createTask(t, project.key, { title: "Unrelated" });
    const page = await search(t.member, { q: "lapt", workspace: t.workspaceId });
    expect(page.items.map((i) => i.task.title)).toEqual(["Laptop setup for Ana", "Order paper"]);
    expect(page.items[0]?.title).toEqual([
      { text: "Laptop", match: true },
      { text: " setup for Ana", match: false },
    ]);
    expect(page.items[1]?.excerpt?.some((s) => s.match && s.text === "Laptop")).toBe(true);
    expect(page.total).toBe(2);
  });

  it("requires every word, ignores case, diacritics and FTS syntax", async () => {
    const { t, project } = await setup();
    await createTask(t, project.key, { title: "Café menu planning" });
    await createTask(t, project.key, { title: "Menu only" });
    expect(titles(await search(t.member, { q: "CAFE menu", workspace: t.workspaceId }))).toEqual([
      "Café menu planning",
    ]);
    for (const q of ['"menu', "menu*)(", "menu:", "^menu"]) {
      const page = await search(t.member, { q, workspace: t.workspaceId });
      expect(titles(page), q).toContain("Menu only");
    }
    // Operator words are plain words, all required, and never an error.
    expect(
      (await search(t.member, { q: "menu AND OR NOT", workspace: t.workspaceId })).items,
    ).toEqual([]);
  });

  it("searches comments only when asked, with the comment's excerpt", async () => {
    const { t, project } = await setup();
    const task = await createTask(t, project.key, { title: "Quiet title" });
    const c = await comment(t, task.ref, "The invoice arrived late");
    expect((await search(t.member, { q: "invoice", workspace: t.workspaceId })).items).toEqual([]);
    const page = await search(t.member, { q: "invoice", workspace: t.workspaceId, comments: "1" });
    expect(page.items[0]?.comment?.id).toBe(c.id);
    expect(page.items[0]?.comment).toMatchObject({ eventId: expect.any(String), sequence: 2 });
    expect(page.items[0]?.comment?.excerpt.some((s) => s.match && s.text === "invoice")).toBe(true);
  });

  it("lists filters-only results newest updated first, 25 a page", async () => {
    const { t, project } = await setup();
    for (let i = 0; i < SEARCH_PAGE_SIZE + 2; i++) {
      await createTask(t, project.key, { title: `Task ${i}`, priority: "high" });
    }
    const first = await search(t.member, { q: "priority:high", workspace: t.workspaceId });
    expect(first.items).toHaveLength(SEARCH_PAGE_SIZE);
    expect(first.total).toBe(SEARCH_PAGE_SIZE + 2);
    expect(first.items[0]?.task.title).toBe(`Task ${SEARCH_PAGE_SIZE + 1}`);
    const second = await search(t.member, {
      q: "priority:high",
      workspace: t.workspaceId,
      cursor: first.nextCursor as string,
    });
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
  });
});

describe("filters", () => {
  it("apply each filter, its negation and any-of, against the tasks' properties", async () => {
    const { t, project, columns } = await setup();
    const done = columns.find((c) => c.category === "done")?.id as string;
    const label = async (name: string) =>
      (
        await json<{ label: { id: string } }>(
          await call(
            req(`/api/workspaces/${t.workspaceId}/labels`, {
              method: "POST",
              cookie: t.member.cookie,
              body: { name },
            }),
          ),
        )
      ).label.id;
    const bug = await label("Bug");
    const ui = await label("UI");
    const a = await createTask(t, project.key, {
      title: "A",
      priority: "high",
      dueDate: "2026-01-10",
    });
    const b = await createTask(t, project.key, { title: "B", priority: "low" });
    await createTask(t, project.key, { title: "C", priority: "urgent", parent: a.ref });
    await assign(t, a.ref, [t.member.id]);
    await assign(t, b.ref, [t.viewer.id]);
    for (const [ref, id] of [
      [a.ref, bug],
      [b.ref, ui],
    ] as const) {
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/labels/${id}`, {
          method: "PUT",
          cookie: t.member.cookie,
        }),
      );
    }
    await moveTo(t, b.ref, done);
    const q = async (query: string, as: TestUser = t.member) =>
      titles(await search(as, { q: query, workspace: t.workspaceId, tz: "UTC" }));

    expect(await q("assignee:me")).toEqual(["A"]);
    expect(await q("assignee:none")).toEqual(["C"]);
    expect(await q(`assignee:${t.viewer.email.split("@")[0]}`)).toEqual(["B"]);
    expect(await q("label:bug")).toEqual(["A"]);
    expect(await q("label:BUG label:ui")).toEqual(["A", "B"]);
    expect(await q("-label:bug")).toEqual(["B", "C"]);
    expect(await q("is:done")).toEqual(["B"]);
    expect(await q("is:open")).toEqual(["A", "C"]);
    expect(await q('status:"done"')).toEqual(["B"]);
    expect(await q("priority:>=high")).toEqual(["A", "C"]);
    expect(await q("priority:low..high")).toEqual(["A", "B"]);
    expect(await q("due:2026-01-10")).toEqual(["A"]);
    expect(await q("due:<2026-02-01")).toEqual(["A"]);
    expect(await q("due:none")).toEqual(["B", "C"]);
    expect(await q("due:overdue")).toEqual(["A"]);
    expect(await q(`parent:${a.ref}`)).toEqual(["C"]);
    expect(await q("created:today")).toEqual(["A", "B", "C"]);
    expect(await q("created:<2000-01-01")).toEqual([]);
    expect(await q("is:open priority:urgent")).toEqual(["C"]);
  });

  it("explain unknown filters and values, and still apply the rest", async () => {
    const { t, project } = await setup();
    await createTask(t, project.key, { title: "Kept", priority: "high" });
    const page = await search(t.member, {
      q: "labl:x label:vendor assignee:nobodyatall status:Nope priority:huge due:someday is:weird parent:ZZ-1 priority:high",
      workspace: t.workspaceId,
    });
    expect(page.problems.map((p) => p.code).sort()).toEqual(
      [
        "bad_date",
        "bad_priority",
        "bad_state",
        "unknown_column",
        "unknown_filter",
        "unknown_label",
        "unknown_person",
        "unknown_task",
      ].sort(),
    );
    // Unknown names match nothing; they're explained, the search isn't widened.
    expect(page.items).toEqual([]);
    const rest = await search(t.member, { q: "labl:x priority:high", workspace: t.workspaceId });
    expect(titles(rest)).toEqual(["Kept"]);
  });

  it("leaves archived tasks out unless asked", async () => {
    const { t, project } = await setup();
    const task = await createTask(t, project.key, { title: "Old thing" });
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect((await search(t.member, { q: "old", workspace: t.workspaceId })).items).toEqual([]);
    const page = await search(t.member, { q: "old is:archived", workspace: t.workspaceId });
    expect(page.items[0]?.task.archivedAt).not.toBeNull();
  });
});

describe("the task-number jump", () => {
  it("returns the task when the person can see it, and searches as text otherwise", async () => {
    const { t, project } = await setup();
    const task = await createTask(t, project.key, { title: "Target" });
    const page = await search(t.member, { q: task.ref.toLowerCase() });
    expect(page.jump).toEqual({ ref: task.ref, workspaceId: t.workspaceId });
    const outsider = await search(t.outsider, { q: task.ref });
    expect(outsider.jump).toBeNull();
    expect(outsider.items).toEqual([]);
  });
});

describe("scope and isolation (spec FR-014, SC-003)", () => {
  it("covers member workspaces globally, and never another workspace's tasks, comments or names", async () => {
    const a = await team();
    const b = await team();
    const pa = await createProject(a);
    const pb = await createProject(b);
    await createTask(a, pa.project.key, { title: "Zebra in A" });
    const secret = await createTask(b, pb.project.key, { title: "Zebra in B" });
    await comment(b, secret.ref, "zebra comment in B");
    await call(
      req(`/api/workspaces/${b.workspaceId}/labels`, {
        method: "POST",
        cookie: b.member.cookie,
        body: { name: "SecretLabel" },
      }),
    );
    const global = await search(a.member, { q: "zebra", comments: "1" });
    expect(titles(global)).toEqual(["Zebra in A"]);
    const probe = await search(a.member, { q: "label:secretlabel" });
    expect(probe.problems.map((p) => p.code)).toEqual(["unknown_label"]);
    const foreign = await call(
      req(`/api/search?q=zebra&workspace=${b.workspaceId}`, { cookie: a.member.cookie }),
    );
    expect(foreign.status).toBe(404);
  });

  it("refuses a project without its workspace, and a query over 500 characters", async () => {
    const t = await team();
    expect(
      (await call(req("/api/search?q=x&project=ABC", { cookie: t.member.cookie }))).status,
    ).toBe(422);
    expect(
      (await call(req(`/api/search?q=${"x".repeat(501)}`, { cookie: t.member.cookie }))).status,
    ).toBe(422);
    expect((await call(req("/api/search?q=x"))).status).toBe(401);
  });
});

describe("index freshness (spec FR-017, SC-004)", () => {
  it("follows every write to titles, descriptions and comments", async () => {
    const { t, project, columns } = await setup();
    const task = await createTask(t, project.key, { title: "Alpha" });
    const find = async (q: string, comments = false) =>
      titles(
        await search(t.member, {
          q,
          workspace: t.workspaceId,
          ...(comments ? { comments: "1" } : {}),
        }),
      );
    expect(await find("alpha")).toEqual(["Alpha"]);
    await patchTask(t, task.ref, { title: "Bravo" });
    expect(await find("alpha")).toEqual([]);
    expect(await find("bravo")).toEqual(["Bravo"]);
    await patchTask(t, task.ref, { description: "Charlie notes" });
    expect(await find("charlie")).toEqual(["Bravo"]);
    // Writes that don't touch the text keep it found.
    await moveTo(t, task.ref, columns.at(-1)?.id as string);
    expect(await find("charlie")).toEqual(["Bravo"]);
    const c = await comment(t, task.ref, "Delta remark");
    expect(await find("delta", true)).toEqual(["Bravo"]);
    expect((await editComment(t, c.id, "Echo remark")).status).toBe(200);
    expect(await find("delta", true)).toEqual([]);
    expect(await find("echo", true)).toEqual(["Bravo"]);
    await deleteComment(t, c.id);
    expect(await find("echo", true)).toEqual([]);
    const { results } = await env.DB.prepare(
      "select count(*) as n from comment_search where comment_id = ?",
    )
      .bind(c.id)
      .all<{ n: number }>();
    expect(results[0]?.n).toBe(0);
  });
});

describe("search budget", () => {
  it("stays within 4 queries, with comments, filters and highlights", async () => {
    const { t, project } = await setup();
    const parent = await createTask(t, project.key, { title: "Parent laptop" });
    await createTask(t, project.key, { title: "Child laptop", parent: parent.ref });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(
        req(`/api/search?q=laptop%20is:open&workspace=${t.workspaceId}&comments=1`, {
          cookie: t.member.cookie,
        }),
      ),
    );
    const page = await json<Page>(res);
    expect(
      page.items.find((i) => i.task.title === "Child laptop")?.ancestors.map((a) => a.ref),
    ).toEqual([parent.ref]);
    await expectBudget(counter, 4, () =>
      run(req("/api/search?q=laptop", { cookie: t.member.cookie })),
    );
  });
});

describe("the board's filter (spec FR-002, research R8)", () => {
  it("narrows a column page to matching tasks in board order, counts them, and explains", async () => {
    const { t, project, columns } = await setup();
    const todo = columns[0]?.id as string;
    await createTask(t, project.key, { title: "Laptop one", columnId: todo });
    await createTask(t, project.key, { title: "Desk", columnId: todo });
    await createTask(t, project.key, { title: "Laptop two", columnId: todo, priority: "high" });
    const page = async (q: string) => {
      const res = await call(
        req(
          `/api/workspaces/${t.workspaceId}/projects/${project.key}/columns/${todo}/tasks?q=${encodeURIComponent(q)}`,
          { cookie: t.viewer.cookie },
        ),
      );
      expect(res.status).toBe(200);
      return json<{ items: { title: string }[]; total: number; problems?: { code: string }[] }>(
        res,
      );
    };
    const laptops = await page("lapt");
    expect(laptops.items.map((i) => i.title)).toEqual(["Laptop one", "Laptop two"]);
    expect(laptops.total).toBe(2);
    expect((await page("lapt priority:high")).items.map((i) => i.title)).toEqual(["Laptop two"]);
    const unknown = await page("label:nothing");
    expect(unknown.items).toEqual([]);
    expect(unknown.problems?.map((p) => p.code)).toEqual(["unknown_label"]);
    // Another project's tasks never leak into this column, even by number.
    const other = await createProject(t);
    await createTask(t, other.project.key, { title: "Laptop elsewhere" });
    expect((await page("laptop")).total).toBe(2);
  });

  it("stays within 4 queries with a filter", async () => {
    const { t, project, columns } = await setup();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(
        req(
          `/api/workspaces/${t.workspaceId}/projects/${project.key}/columns/${columns[0]?.id}/tasks?q=laptop%20label:bug`,
          { cookie: t.member.cookie },
        ),
      ),
    );
    expect(res.status).toBe(200);
  });
});

describe("review fixes", () => {
  it("keeps undated tasks out of -due:overdue's exclusion, and refuses pages past the cap", async () => {
    const { t, project } = await setup();
    await createTask(t, project.key, { title: "Undated" });
    await createTask(t, project.key, { title: "Late", dueDate: "2020-01-01" });
    const page = await search(t.member, { q: "-due:overdue", workspace: t.workspaceId });
    expect(titles(page)).toEqual(["Undated"]);
    const past = await search(t.member, { q: "", workspace: t.workspaceId, cursor: "5000" });
    expect(past.items).toEqual([]);
    expect(past.nextCursor).toBeNull();
  });

  it("filters the board by a task reference as text", async () => {
    const { t, project, columns } = await setup();
    const todo = columns[0]?.id as string;
    const target = await createTask(t, project.key, { title: "Target", columnId: todo });
    await createTask(t, project.key, { title: "Other", columnId: todo });
    const res = await call(
      req(
        `/api/workspaces/${t.workspaceId}/projects/${project.key}/columns/${todo}/tasks?q=${target.ref}`,
        { cookie: t.member.cookie },
      ),
    );
    const body = await json<{ items: { title: string }[] }>(res);
    // "KEY-n" searches its words: the number appears in no title here, so nothing matches.
    expect(body.items.map((i) => i.title)).not.toContain("Other");
  });

  it("doesn't jump when the reference exists in two of the person's workspaces", async () => {
    const a = await team();
    const b = await team();
    const key = "DUPE";
    const pa = await createProject(a, a.member, { key });
    const pb = await createProject(b, b.member, { key });
    await createTask(a, pa.project.key, { title: "In A" });
    await createTask(b, pb.project.key, { title: "In B" });
    await env.DB.prepare(
      "insert into member (id, organizationId, userId, role, createdAt) values (?, ?, ?, 'member', ?)",
    )
      .bind(`dupe-${a.member.id}`, b.workspaceId, a.member.id, new Date().toISOString())
      .run();
    const page = await search(a.member, { q: `${key}-1` });
    expect(page.jump).toBeNull();
  });
});
