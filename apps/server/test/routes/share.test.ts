/**
 * Feature 014 User Story 3 (FR-006–FR-017, contracts "Sharing"): a project's public link for its
 * members and admins, and the public reads for anyone with it. Covers roles, idempotent turn-on,
 * replace and off, the allowlist, archive and isolation, paging, headers, the rate limit, audit
 * entries and budgets.
 */
import { env } from "cloudflare:workers";
import { mentionToken } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { uploadRequest } from "../support/attachments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { type ApiTask, createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Link {
  enabled: boolean;
  url: string | null;
  enabledAt: number | null;
}

const linkPath = (t: Team, key: string) =>
  `/api/workspaces/${t.workspaceId}/projects/${key}/public-link`;

async function link(t: Team, key: string, as: TestUser, method = "GET", suffix = "") {
  return call(req(`${linkPath(t, key)}${suffix}`, { method, cookie: as.cookie }));
}

async function turnOn(t: Team, key: string): Promise<string> {
  const res = await link(t, key, t.admin, "PUT");
  expect(res.status, await res.clone().text()).toBe(200);
  const body = await json<Link>(res);
  expect(body.enabled).toBe(true);
  return tokenOf(body.url);
}

function tokenOf(url: string | null): string {
  const m = /\/share\/([A-Za-z0-9_-]+)$/.exec(url ?? "");
  expect(m, `a share URL: ${url}`).not.toBeNull();
  return m?.[1] as string;
}

const share = (path: string) => call(req(`/api/share/${path}`, { origin: null }));

async function shared(token: string) {
  return json<{
    appName: string;
    project: Record<string, unknown>;
    columns: { id: string; name: string; taskCount: number }[];
  }>(await share(token));
}

async function setup() {
  const t = await team();
  const { project, columns } = await createProject(t);
  return { t, key: project.key, projectId: project.id, columns };
}

describe("the public link, for the workspace", () => {
  it("starts off; members and viewers read it; only admins change it", async () => {
    const { t, key } = await setup();
    for (const who of [t.viewer, t.member, t.admin]) {
      const res = await link(t, key, who);
      expect(res.status).toBe(200);
      expect(await json(res)).toEqual({ enabled: false, url: null, enabledAt: null });
    }
    for (const [method, suffix] of [
      ["PUT", ""],
      ["DELETE", ""],
      ["POST", "/replace"],
    ] as const) {
      for (const who of [t.member, t.viewer]) {
        const res = await link(t, key, who, method, suffix);
        expect(res.status).toBe(403);
        expect((await json<{ code: string }>(res)).code).toBe("FORBIDDEN");
      }
    }
    // Like every workspace route, an outsider can't tell the project exists.
    expect((await link(t, key, t.outsider)).status).toBe(404);
  });

  it("turns on once, shows the same link to everyone, and marks the project public", async () => {
    const { t, key } = await setup();
    const token = await turnOn(t, key);
    expect(token).toHaveLength(43);
    expect(tokenOf((await json<Link>(await link(t, key, t.admin, "PUT"))).url)).toBe(token);
    const forViewer = await json<Link>(await link(t, key, t.viewer));
    expect(forViewer).toMatchObject({ enabled: true, url: `https://ppm.test/share/${token}` });
    const project = await json<{ project: { publicLink: boolean } }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/projects/${key}`, { cookie: t.viewer.cookie }),
      ),
    );
    expect(project.project.publicLink).toBe(true);
  });

  it("stores only a hash and an encrypted copy of the token", async () => {
    const { t, key, projectId } = await setup();
    const token = await turnOn(t, key);
    const row = await env.DB.prepare(
      "select public_token_hash as h, public_token_enc as e, public_enabled_by as b from project where id = ?",
    )
      .bind(projectId)
      .first<{ h: string; e: string; b: string }>();
    expect(row?.h).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.e.startsWith("$ba$")).toBe(true);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.b).toBe(t.admin.id);
  });

  it("replaces the link: the old one stops at once and the new one works", async () => {
    const { t, key } = await setup();
    const old = await turnOn(t, key);
    const res = await link(t, key, t.admin, "POST", "/replace");
    expect(res.status).toBe(200);
    const fresh = tokenOf((await json<Link>(res)).url);
    expect(fresh).not.toBe(old);
    expect((await share(old)).status).toBe(404);
    expect((await share(fresh)).status).toBe(200);
  });

  it("turns off: the link stops at once; replacing an off link is not found", async () => {
    const { t, key } = await setup();
    const token = await turnOn(t, key);
    const res = await link(t, key, t.admin, "DELETE");
    expect(await json(res)).toEqual({ enabled: false, url: null, enabledAt: null });
    expect((await share(token)).status).toBe(404);
    expect((await link(t, key, t.admin, "DELETE")).status).toBe(200);
    expect((await link(t, key, t.admin, "POST", "/replace")).status).toBe(404);
  });

  it("can't be turned on or replaced in an archived project, but can be turned off", async () => {
    const { t, key } = await setup();
    await turnOn(t, key);
    await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}/archive`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    const replace = await link(t, key, t.admin, "POST", "/replace");
    expect((await json<{ code: string }>(replace)).code).toBe("PROJECT_ARCHIVED");
    expect((await link(t, key, t.admin, "DELETE")).status).toBe(200);
    const on = await link(t, key, t.admin, "PUT");
    expect(on.status).toBe(409);
    expect((await json<{ code: string }>(on)).code).toBe("PROJECT_ARCHIVED");
  });

  it("writes an audit entry for on, replace and off, and none for a no-op", async () => {
    const { t, key, projectId } = await setup();
    await turnOn(t, key);
    await link(t, key, t.admin, "PUT");
    await link(t, key, t.admin, "POST", "/replace");
    await link(t, key, t.admin, "DELETE");
    await link(t, key, t.admin, "DELETE");
    const { results } = await env.DB.prepare(
      "select action, actor_user_id, workspace_id, target_snapshot from audit_log_entry where target_type = 'project' and target_id = ? order by at, rowid",
    )
      .bind(projectId)
      .all<{
        action: string;
        actor_user_id: string;
        workspace_id: string;
        target_snapshot: string;
      }>();
    expect(results.map((r) => r.action)).toEqual([
      "project.public_link_enabled",
      "project.public_link_replaced",
      "project.public_link_disabled",
    ]);
    for (const r of results) {
      expect(r.actor_user_id).toBe(t.admin.id);
      expect(r.workspace_id).toBe(t.workspaceId);
      expect(JSON.parse(r.target_snapshot)).toEqual({ name: "Onboarding", key });
    }
  });

  it("stays within its query budgets", async () => {
    const { t, key } = await setup();
    const counter = countingD1(env.DB);
    const run = (method: string, path: string) =>
      callWith(req(path, { method, cookie: t.admin.cookie }), { DB: counter.db });
    // Warms the session cache, as the other budget tests do.
    await run("GET", `/api/workspaces/${t.workspaceId}/projects/${key}/public-link`);
    await expectBudget(counter, 3, () =>
      run("GET", `/api/workspaces/${t.workspaceId}/projects/${key}/public-link`),
    );
    await expectBudget(counter, 4, () =>
      run("PUT", `/api/workspaces/${t.workspaceId}/projects/${key}/public-link`),
    );
    await expectBudget(counter, 4, () =>
      run("POST", `/api/workspaces/${t.workspaceId}/projects/${key}/public-link/replace`),
    );
    await expectBudget(counter, 4, () =>
      run("DELETE", `/api/workspaces/${t.workspaceId}/projects/${key}/public-link`),
    );
  });
});

describe("the public view, for anyone with the link", () => {
  it("shows the project and its statuses with top-level counts", async () => {
    const { t, key, columns } = await setup();
    const parent = await createTask(t, key, { title: "Parent" });
    await createTask(t, key, { title: "Child", parent: parent.ref });
    const token = await turnOn(t, key);
    const view = await shared(token);
    expect(view.appName).toBeTruthy();
    expect(view.project).toEqual({ key, name: "Onboarding", description: null });
    expect(view.columns.map((c) => c.id)).toEqual(columns.map((c) => c.id));
    const first = view.columns.find((c) => c.id === parent.columnId);
    expect(first?.taskCount).toBe(1);
    expect(Object.keys(view.columns[0] ?? {}).sort()).toEqual(
      ["category", "color", "icon", "id", "name", "taskCount"].sort(),
    );
  });

  it("never returns people, comments or anything outside the allowlist", async () => {
    const { t, key } = await setup();
    const label = await json<{ label: { id: string } }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/labels`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { name: "Bug", color: "rose" },
        }),
      ),
    );
    const secretComment = "only-for-members-comment";
    const task = await createTask(t, key, {
      title: "Fix login",
      description: `Ask ${mentionToken(t.admin.id, t.admin.name)} about it.`,
      assigneeIds: [t.member.id],
      priority: "high",
      dueDate: "2026-12-05",
    });
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/labels/${label.label.id}`, {
        method: "PUT",
        cookie: t.member.cookie,
      }),
    );
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: secretComment },
      }),
    );
    const token = await turnOn(t, key);
    const page = await share(`${token}/columns/${task.columnId}/tasks`);
    const detail = await share(`${token}/tasks/${task.ref}`);
    const project = await share(token);
    const texts = [await page.text(), await detail.text(), await project.text()].join("\n");
    for (const person of [t.admin, t.member, t.viewer]) {
      expect(texts).not.toContain(person.id);
      expect(texts).not.toContain(person.email);
      expect(texts).not.toContain(person.name);
    }
    expect(texts).not.toContain(secretComment);
    expect(texts).not.toContain(task.id);
    expect(texts).not.toContain(t.workspaceId);
    const { task: d } = JSON.parse(await (await share(`${token}/tasks/${task.ref}`)).text()) as {
      task: Record<string, unknown>;
    };
    expect(Object.keys(d).sort()).toEqual(
      [
        "columnId",
        "description",
        "dueDate",
        "labels",
        "moreSubtasks",
        "number",
        "parent",
        "priority",
        "progress",
        "ref",
        "statusCategory",
        "subtasks",
        "title",
      ].sort(),
    );
    expect(d).toMatchObject({
      ref: task.ref,
      title: "Fix login",
      description: "Ask @… about it.",
      priority: "high",
      dueDate: "2026-12-05",
      labels: [{ name: "Bug", color: "rose" }],
      parent: null,
    });
  });

  it("pages a status's top-level tasks in board order, 50 at a time, with the total", async () => {
    const { t, key } = await setup();
    const tasks: ApiTask[] = [];
    for (let i = 0; i < 51; i++) tasks.push(await createTask(t, key, { title: `Task ${i}` }));
    await createTask(t, key, { title: "Sub", parent: tasks[0]?.ref });
    const token = await turnOn(t, key);
    const columnId = tasks[0]?.columnId as string;
    const first = await json<{ items: { ref: string }[]; nextCursor: string; total: number }>(
      await share(`${token}/columns/${columnId}/tasks`),
    );
    expect(first.items).toHaveLength(50);
    expect(first.total).toBe(51);
    const second = await json<{ items: { ref: string }[]; nextCursor: null; total?: number }>(
      await share(
        `${token}/columns/${columnId}/tasks?cursor=${encodeURIComponent(first.nextCursor)}`,
      ),
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(second.total).toBeUndefined();
    const refs = [...first.items, ...second.items].map((i) => i.ref);
    expect(new Set(refs)).toEqual(new Set(tasks.map((x) => x.ref)));
    expect(refs).not.toContain("Sub");
    // A column outside the project's workflow isn't found.
    expect((await share(`${token}/columns/no-such-column/tasks`)).status).toBe(404);
  });

  it("starts from the top on a cursor it didn't make, and redacts mentions in the project description", async () => {
    const { t, key } = await setup();
    const task = await createTask(t, key, { title: "A" });
    await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${key}`, {
        method: "PATCH",
        cookie: t.member.cookie,
        body: { description: `Run by ${mentionToken(t.admin.id, t.admin.name)}` },
      }),
    );
    const token = await turnOn(t, key);
    const forged = encodeURIComponent(btoa(JSON.stringify([[1], 2])));
    const res = await share(`${token}/columns/${task.columnId}/tasks?cursor=${forged}`);
    expect(res.status).toBe(200);
    expect((await json<{ items: unknown[] }>(res)).items).toHaveLength(1);
    const view = await shared(token);
    expect(view.project.description).toBe("Run by @…");
  });

  it("shows no files: an attached image in a description reads as Image (feature 008 FR-022)", async () => {
    const { t, key } = await setup();
    const task = await createTask(t, key, { title: "With image" });
    const upload = await call(
      uploadRequest(t.workspaceId, task.ref, t.member.cookie, "abc", { name: "plan.png" }),
    );
    expect(upload.status).toBe(201);
    const { attachment } = await json<{ attachment: { id: string } }>(upload);
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, {
        method: "PATCH",
        cookie: t.member.cookie,
        body: { description: `Look ![plan.png](attachment:${attachment.id}) here` },
      }),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const token = await turnOn(t, key);
    const text = await (await share(`${token}/tasks/${task.ref}`)).text();
    expect(text).not.toContain(attachment.id);
    expect(text).not.toContain("plan.png");
    const { task: d } = JSON.parse(text) as { task: { description: string } };
    expect(d.description).toBe("Look Image here");
  });

  it("shows a task's parent and subtasks, and hides archived tasks and other projects", async () => {
    const { t, key } = await setup();
    const parent = await createTask(t, key, { title: "Parent" });
    const kept = await createTask(t, key, { title: "Kept", parent: parent.ref });
    const gone = await createTask(t, key, { title: "Gone", parent: parent.ref });
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${gone.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    const token = await turnOn(t, key);
    const detail = await json<{
      task: { subtasks: { ref: string }[]; moreSubtasks: number; progress: unknown };
    }>(await share(`${token}/tasks/${parent.ref}`));
    expect(detail.task.subtasks.map((s) => s.ref)).toEqual([kept.ref]);
    expect(detail.task.moreSubtasks).toBe(0);
    const child = await json<{ task: { parent: unknown } }>(
      await share(`${token}/tasks/${kept.ref}`),
    );
    expect(child.task.parent).toEqual({ ref: parent.ref, title: "Parent" });

    const other = await createProject(t);
    const elsewhere = await createTask(t, other.project.key, { title: "Elsewhere" });
    for (const ref of [gone.ref, elsewhere.ref, `${key}-9999`, "not-a-ref"]) {
      const res = await share(`${token}/tasks/${ref}`);
      expect(res.status, ref).toBe(404);
      expect((await json<{ details?: { reason?: string } }>(res)).details?.reason).toBe("task");
    }
  });

  it("gives the same not-found to unknown, off, archived-project and archived-workspace links", async () => {
    const { t, key, projectId } = await setup();
    const task = await createTask(t, key, { title: "A" });
    const token = await turnOn(t, key);
    const deadTask = async (tk: string) => {
      const res = await share(`${tk}/tasks/${task.ref}`);
      expect(res.status).toBe(404);
      expect((await json<{ details?: unknown }>(res)).details).toBeUndefined();
    };
    expect((await share("x".repeat(43))).status).toBe(404);
    await deadTask("x".repeat(43));
    await env.DB.prepare("update project set archived_at = 1, archived_by = ? where id = ?")
      .bind(t.admin.id, projectId)
      .run();
    expect((await share(token)).status).toBe(404);
    await deadTask(token);
    await env.DB.prepare("update project set archived_at = null, archived_by = null where id = ?")
      .bind(projectId)
      .run();
    expect((await share(token)).status).toBe(200);
    await env.DB.prepare(`update "organization" set "archivedAt" = 1 where id = ?`)
      .bind(t.workspaceId)
      .run();
    expect((await share(token)).status).toBe(404);
    expect((await share(`${token}/columns/${task.columnId}/tasks`)).status).toBe(404);
  });

  it("carries no-store, noindex and no-referrer, on errors too, and needs no session", async () => {
    const { t, key } = await setup();
    const token = await turnOn(t, key);
    for (const res of [await share(token), await share("nope")]) {
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    }
  });

  it("is rate limited per IP, separately from sign-in", async () => {
    const keys: string[] = [];
    const limited = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: false };
      },
    };
    const res = await callWith(
      req("/api/share/anything", { origin: null, headers: { "cf-connecting-ip": "203.0.113.9" } }),
      { SHARE_RATE_LIMITER: limited },
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(keys).toEqual(["203.0.113.9"]);
  });

  it("costs one query per public read", async () => {
    const { t, key } = await setup();
    const task = await createTask(t, key, { title: "A" });
    const token = await turnOn(t, key);
    const counter = countingD1(env.DB);
    const run = (path: string) => callWith(req(path, { origin: null }), { DB: counter.db });
    await expectBudget(counter, 1, () => run(`/api/share/${token}`));
    await expectBudget(counter, 1, () => run(`/api/share/${token}/columns/${task.columnId}/tasks`));
    await expectBudget(counter, 1, () => run(`/api/share/${token}/tasks/${task.ref}`));
  });
});
