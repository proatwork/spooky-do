/**
 * Feature 009 User Stories 3 and 4: workspace templates and their columns (spec FR-009–FR-018,
 * FR-022, FR-023; contracts "Workspace templates and settings"). Copy-to-create, versioned edits,
 * limits, read-only company templates, defaults, category changes and column removal that move
 * tasks in the background with counters and history intact.
 */

import { env } from "cloudflare:workers";
import { MAX_COLUMNS_PER_TEMPLATE, STARTER_TEMPLATE_ID } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { counterMismatches, strandedTasks } from "../support/counters";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { notificationsOf, settle } from "../support/notifications";
import {
  changeEvents,
  columnTasks,
  createProject,
  createTask,
  type Team,
  team,
} from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";
import { linkProject, pendingMove, settleMoves } from "../support/workflows";

interface ApiColumn {
  id: string;
  name: string;
  category: string;
  color: string;
  icon: string;
}
interface ApiTemplate {
  id: string;
  name: string;
  scope: string;
  version: number;
  columns: ApiColumn[];
  isCompanyDefault: boolean;
  isWorkspaceDefault?: boolean;
  usage: { projects: number; workspaces?: number };
}

const base = (t: Team) => `/api/workspaces/${t.workspaceId}/templates`;

async function send(t: Team, method: string, path: string, body?: unknown, as: TestUser = t.admin) {
  return call(req(path, { method, cookie: as.cookie, body }));
}

async function ok<T>(res: Response, status = 200): Promise<T> {
  expect(res.status, await res.clone().text()).toBe(status);
  return json<T>(res);
}

async function newTemplate(t: Team, name = "Delivery", from = STARTER_TEMPLATE_ID) {
  return (
    await ok<{ template: ApiTemplate }>(
      await send(t, "POST", base(t), { name, fromTemplateId: from }),
      201,
    )
  ).template;
}

async function addColumn(t: Team, tpl: ApiTemplate, body: Record<string, unknown>) {
  return (
    await ok<{ template: ApiTemplate }>(
      await send(t, "POST", `${base(t)}/${tpl.id}/columns`, { version: tpl.version, ...body }),
      201,
    )
  ).template;
}

async function patchColumn(
  t: Team,
  tpl: ApiTemplate,
  columnId: string,
  body: Record<string, unknown>,
) {
  return send(t, "PATCH", `${base(t)}/${tpl.id}/columns/${columnId}`, {
    version: tpl.version,
    ...body,
  });
}

async function removeColumn(
  t: Team,
  tpl: ApiTemplate,
  columnId: string,
  body: Record<string, unknown> = {},
) {
  return send(t, "DELETE", `${base(t)}/${tpl.id}/columns/${columnId}`, {
    version: tpl.version,
    ...body,
  });
}

const named = (tpl: ApiTemplate, name: string) =>
  tpl.columns.find((c) => c.name === name) as ApiColumn;

async function projectOn(t: Team, tpl: ApiTemplate) {
  const { project } = await createProject(t);
  await linkProject(project.id, tpl.id);
  return project;
}

describe("workspace templates", () => {
  it("are created as copies, listed with the company's, and read-only for members", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    expect(tpl).toMatchObject({ name: "Delivery", scope: "workspace", version: 1 });
    expect(tpl.columns.map((c) => c.name)).toEqual(["To Do", "In Progress", "Done"]);
    expect(tpl.columns[0]?.id).not.toBe("wfc_todo");

    const list = await ok<{ templates: ApiTemplate[]; settings: { defaultTemplateId: string } }>(
      await send(t, "GET", base(t), undefined, t.viewer),
    );
    expect(list.templates.map((x) => [x.name, x.scope])).toEqual([
      ["Delivery", "workspace"],
      ["Starter", "company"],
    ]);
    expect(list.settings).toMatchObject({ defaultTemplateId: STARTER_TEMPLATE_ID });
    expect(
      (await send(t, "POST", base(t), { name: "X", fromTemplateId: tpl.id }, t.member)).status,
    ).toBe(403);
    expect((await send(t, "GET", base(t), undefined, t.outsider)).status).toBe(404);
  });

  it("refuse a name taken in the workspace, ignoring case, and another workspace's template", async () => {
    const t = await team();
    const other = await team();
    await newTemplate(t, "Delivery");
    const taken = await send(t, "POST", base(t), {
      name: "delivery",
      fromTemplateId: STARTER_TEMPLATE_ID,
    });
    expect(taken.status).toBe(409);
    expect((await json<{ code: string }>(taken)).code).toBe("TEMPLATE_NAME_TAKEN");
    const foreign = await newTemplate(other, "Theirs");
    expect((await send(t, "GET", `${base(t)}/${foreign.id}`)).status).toBe(404);
    expect(
      (await send(t, "POST", base(t), { name: "Copy", fromTemplateId: foreign.id })).status,
    ).toBe(404);
  });

  it("keep company templates read-only from a workspace", async () => {
    const t = await team();
    const res = await send(t, "POST", `${base(t)}/${STARTER_TEMPLATE_ID}/columns`, {
      name: "Review",
      category: "in_progress",
      version: 1,
    });
    expect(res.status).toBe(403);
    expect(
      (await send(t, "PATCH", `${base(t)}/${STARTER_TEMPLATE_ID}`, { name: "Mine", version: 1 }))
        .status,
    ).toBe(403);
  });

  it("add, rename, recolour, re-icon and reorder columns, in rank order", async () => {
    const t = await team();
    let tpl = await newTemplate(t);
    tpl = await addColumn(t, tpl, { name: "Backlog", category: "backlog", after: null });
    tpl = await addColumn(t, tpl, {
      name: "Review",
      category: "in_progress",
      after: named(tpl, "In Progress").id,
      color: "teal",
    });
    expect(tpl.columns.map((c) => c.name)).toEqual([
      "Backlog",
      "To Do",
      "In Progress",
      "Review",
      "Done",
    ]);
    expect(named(tpl, "Backlog").icon).toBe("circle-dashed");
    expect(named(tpl, "Review").color).toBe("teal");

    tpl = (
      await ok<{ template: ApiTemplate }>(
        await patchColumn(t, tpl, named(tpl, "Review").id, {
          name: "In review",
          icon: "eye",
          after: named(tpl, "Backlog").id,
        }),
      )
    ).template;
    expect(tpl.columns.map((c) => c.name)).toEqual([
      "Backlog",
      "In review",
      "To Do",
      "In Progress",
      "Done",
    ]);
    expect(named(tpl, "In review").icon).toBe("eye");
    expect(tpl.version).toBe(4);
  });

  it("refuse an edit made from a stale copy, returning the current template", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    await addColumn(t, tpl, { name: "Review", category: "in_progress" });
    const stale = await send(t, "POST", `${base(t)}/${tpl.id}/columns`, {
      name: "QA",
      category: "in_progress",
      version: tpl.version,
    });
    expect(stale.status).toBe(409);
    const body = await json<{ code: string; details: { template: ApiTemplate } }>(stale);
    expect(body.code).toBe("TEMPLATE_CHANGED");
    expect(body.details.template.columns.map((c) => c.name)).toContain("Review");
    expect(body.details.template.columns.map((c) => c.name)).not.toContain("QA");
  });

  it("hold at most 20 columns and at least one", async () => {
    const t = await team();
    let tpl = await newTemplate(t);
    while (tpl.columns.length < MAX_COLUMNS_PER_TEMPLATE) {
      tpl = await addColumn(t, tpl, { name: `C${tpl.columns.length}`, category: "todo" });
    }
    const full = await send(t, "POST", `${base(t)}/${tpl.id}/columns`, {
      name: "One more",
      category: "todo",
      version: tpl.version,
    });
    expect((await json<{ code: string }>(full)).code).toBe("COLUMN_LIMIT");

    let small = await newTemplate(t, "Small");
    for (const name of ["To Do", "In Progress"]) {
      small = (
        await ok<{ template: ApiTemplate }>(await removeColumn(t, small, named(small, name).id))
      ).template;
    }
    const last = await removeColumn(t, small, named(small, "Done").id);
    expect((await json<{ code: string }>(last)).code).toBe("LAST_COLUMN");
  });

  it("set the workspace default, which new projects use, and fall back to the company's", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    const set = await ok<{
      settings: { defaultTemplateId: string; inheritsCompanyDefault: boolean };
    }>(
      await send(t, "PUT", `/api/workspaces/${t.workspaceId}/workflow-settings`, {
        defaultTemplateId: tpl.id,
      }),
    );
    expect(set.settings).toEqual({
      defaultTemplateId: tpl.id,
      inheritsCompanyDefault: false,
      allowDetach: true,
    });
    const list = await ok<{ templates: ApiTemplate[] }>(await send(t, "GET", base(t)));
    expect(list.templates.find((x) => x.id === tpl.id)?.isWorkspaceDefault).toBe(true);
    const back = await ok<{ settings: { defaultTemplateId: string } }>(
      await send(t, "PUT", `/api/workspaces/${t.workspaceId}/workflow-settings`, {
        defaultTemplateId: null,
      }),
    );
    expect(back.settings.defaultTemplateId).toBe(STARTER_TEMPLATE_ID);
    const other = await team();
    const foreign = await newTemplate(other, "Foreign");
    expect(
      (
        await send(t, "PUT", `/api/workspaces/${t.workspaceId}/workflow-settings`, {
          defaultTemplateId: foreign.id,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await send(
          t,
          "PUT",
          `/api/workspaces/${t.workspaceId}/workflow-settings`,
          { allowDetach: false },
          t.member,
        )
      ).status,
    ).toBe(403);
  });

  it("can't be deleted while used or a default, and say which projects use them", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    const project = await projectOn(t, tpl);
    const used = await send(t, "DELETE", `${base(t)}/${tpl.id}`);
    expect(used.status).toBe(409);
    const body = await json<{ code: string; details: { projects: { key: string }[] } }>(used);
    expect(body.code).toBe("TEMPLATE_IN_USE");
    expect(body.details.projects.map((p) => p.key)).toEqual([project.key]);
    await linkProject(project.id, STARTER_TEMPLATE_ID);
    expect((await send(t, "DELETE", `${base(t)}/${tpl.id}`)).status).toBe(204);
    expect((await send(t, "GET", `${base(t)}/${tpl.id}`)).status).toBe(404);
    // Its name is free again.
    await newTemplate(t, "Delivery");
  });

  it("record every change in the audit log", async () => {
    const t = await team();
    let tpl = await newTemplate(t);
    tpl = await addColumn(t, tpl, { name: "Review", category: "in_progress" });
    await removeColumn(t, tpl, named(tpl, "Review").id);
    const { results } = await env.DB.prepare(
      "select action, workspace_id from audit_log_entry where target_id = ? order by at, id",
    )
      .bind(tpl.id)
      .all<{ action: string; workspace_id: string }>();
    expect(results.map((r) => r.action)).toEqual([
      "template.created",
      "template.column_added",
      "template.column_removed",
    ]);
    expect(new Set(results.map((r) => r.workspace_id))).toEqual(new Set([t.workspaceId]));
  });
});

describe("changing a column's category", () => {
  it("counts the tasks it affects, then re-counts them and their parents' progress", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    const doing = named(tpl, "In Progress");
    const a = await projectOn(t, tpl);
    const b = await projectOn(t, tpl);
    const parent = await createTask(t, a.key, {
      title: "Parent",
      columnId: named(tpl, "To Do").id,
    });
    await createTask(t, a.key, { title: "Child", columnId: doing.id, parent: parent.ref });
    await createTask(t, b.key, { title: "Other", columnId: doing.id });

    const usage = await ok<{ tasks: number; projects: number; crossesDone: boolean }>(
      await send(
        t,
        "GET",
        `${base(t)}/${tpl.id}/columns/${doing.id}/usage?category=done`,
        undefined,
        t.viewer,
      ),
    );
    expect(usage).toEqual({ tasks: 2, projects: 2, crossesDone: true });

    await ok(await patchColumn(t, tpl, doing.id, { category: "done" }));
    await settleMoves();
    for (const p of [a, b]) {
      expect(await counterMismatches(p.id)).toEqual([]);
      expect(await strandedTasks(p.id)).toEqual([]);
    }
    const read = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${parent.ref}`, { cookie: t.member.cookie }),
    );
    expect((await json<{ task: { progress: { done: number } } }>(read)).task.progress.done).toBe(1);
  });

  it("waits for a running change before starting another", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    const p = await projectOn(t, tpl);
    const todo = named(tpl, "To Do");
    await createTask(t, p.key, { title: "One", columnId: todo.id });
    // A change still running (the consumer may drain a real one first, so it's written here).
    await pendingMove(p.id, todo.id, todo.id, t.admin.id, "category");
    const second = await patchColumn(t, tpl, todo.id, { category: "backlog" });
    expect((await json<{ code: string }>(second)).code).toBe("WORKFLOW_CHANGE_RUNNING");
    const remove = await removeColumn(t, tpl, todo.id, { targetColumnId: named(tpl, "Done").id });
    expect((await json<{ code: string }>(remove)).code).toBe("WORKFLOW_CHANGE_RUNNING");
    // Renames don't move tasks and are always allowed.
    expect((await patchColumn(t, tpl, todo.id, { name: "Ready" })).status).toBe(200);
    await settleMoves();
  });
});

describe("removing a column", () => {
  it("needs a target when it has tasks, then moves them to its end in order, with history", async () => {
    const t = await team();
    let tpl = await newTemplate(t);
    tpl = await addColumn(t, tpl, {
      name: "Review",
      category: "in_progress",
      after: named(tpl, "In Progress").id,
    });
    const review = named(tpl, "Review");
    const done = named(tpl, "Done");
    const todo = named(tpl, "To Do");
    const a = await projectOn(t, tpl);
    const b = await projectOn(t, tpl);
    const first = await createTask(t, a.key, { title: "First", columnId: todo.id });
    const move = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${first.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: review.id },
      }),
    );
    expect(move.status).toBe(200);
    const second = await createTask(t, a.key, { title: "Second", columnId: review.id });
    const parent = await createTask(t, b.key, { title: "Parent", columnId: todo.id });
    await createTask(t, b.key, { title: "Child", columnId: review.id, parent: parent.ref });
    const already = await createTask(t, a.key, { title: "Already done", columnId: done.id });

    const needs = await removeColumn(t, tpl, review.id);
    expect((await json<{ code: string }>(needs)).code).toBe("COLUMN_TARGET_REQUIRED");
    const usage = await ok<{ tasks: number; projects: number }>(
      await send(t, "GET", `${base(t)}/${tpl.id}/columns/${review.id}/usage`),
    );
    expect(usage).toMatchObject({ tasks: 3, projects: 2 });

    const removed = (
      await ok<{ template: ApiTemplate }>(
        await removeColumn(t, tpl, review.id, { targetColumnId: done.id }),
      )
    ).template;
    expect(removed.columns.map((c) => c.name)).not.toContain("Review");

    // A removed column refuses drops at once, whether or not its tasks have moved yet.
    const drop = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${already.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: review.id },
      }),
    );
    expect((await json<{ code: string }>(drop)).code).toBe("COLUMN_REMOVING");

    await settleMoves();
    const after = await ok<{ movingColumns: unknown[] }>(
      await send(t, "GET", `/api/workspaces/${t.workspaceId}/projects/${a.key}`),
    );
    expect(after.movingColumns).toEqual([]);
    const inDone = await columnTasks(t, a.key, done.id);
    expect(inDone.map((x) => x.title)).toEqual(["Already done", "First", "Second"]);
    for (const p of [a, b]) {
      expect(await counterMismatches(p.id)).toEqual([]);
      expect(await strandedTasks(p.id)).toEqual([]);
    }
    const events = await changeEvents(first.id);
    const moves = events
      .filter((e) => e.action === "task.moved")
      .map((e) => JSON.parse(e.changes as string));
    expect(moves.at(-1)).toMatchObject({
      fromColumnId: review.id,
      columnId: done.id,
      reason: "removed",
    });
    const timeline = await ok<{ columns: Record<string, { name: string }> }>(
      await send(t, "GET", `/api/workspaces/${t.workspaceId}/tasks/${first.ref}/timeline`),
    );
    expect(timeline.columns[review.id]).toEqual({ name: "Review" });
    void second;
  });

  it("notifies nobody about the tasks it moves", async () => {
    const t = await team();
    let tpl = await newTemplate(t);
    tpl = await addColumn(t, tpl, { name: "Review", category: "in_progress" });
    const p = await projectOn(t, tpl);
    await createTask(t, p.key, {
      title: "Watched",
      columnId: named(tpl, "Review").id,
      assigneeIds: [t.viewer.id],
    });
    await settle();
    const before = (await notificationsOf(t.viewer.id)).length;
    await ok(
      await removeColumn(t, tpl, named(tpl, "Review").id, {
        targetColumnId: named(tpl, "Done").id,
      }),
    );
    await settleMoves();
    await settle();
    expect((await notificationsOf(t.viewer.id)).length).toBe(before);
  });

  it("asks nothing for an empty column", async () => {
    const t = await team();
    const tpl = await newTemplate(t);
    expect((await removeColumn(t, tpl, named(tpl, "In Progress").id)).status).toBe(200);
  });
});

describe("template budgets", () => {
  it("stay within budget", async () => {
    const t = await team();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.admin.cookie }));
    await expectBudget(counter, 3, () =>
      run(req(`/api/workspaces/${t.workspaceId}/templates`, { cookie: t.admin.cookie })),
    );
    const created = await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { name: "Budget", fromTemplateId: STARTER_TEMPLATE_ID },
        }),
      ),
    );
    let { template: tpl } = await json<{ template: ApiTemplate }>(created);
    await expectBudget(counter, 3, () =>
      run(req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}`, { cookie: t.admin.cookie })),
    );
    const renamed = await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}`, {
          method: "PATCH",
          cookie: t.admin.cookie,
          body: { name: "Budgeted", version: tpl.version },
        }),
      ),
    );
    tpl = (await json<{ template: ApiTemplate }>(renamed)).template;
    const added = await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}/columns`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { name: "Review", category: "in_progress", version: tpl.version },
        }),
      ),
    );
    tpl = (await json<{ template: ApiTemplate }>(added)).template;
    const review = named(tpl, "Review");
    await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}/columns/${review.id}/usage`, {
          cookie: t.admin.cookie,
        }),
      ),
    );
    const patched = await expectBudget(counter, 6, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}/columns/${review.id}`, {
          method: "PATCH",
          cookie: t.admin.cookie,
          body: { category: "done", version: tpl.version },
        }),
      ),
    );
    tpl = (await json<{ template: ApiTemplate }>(patched)).template;
    await expectBudget(counter, 6, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}/columns/${review.id}`, {
          method: "DELETE",
          cookie: t.admin.cookie,
          body: { version: tpl.version },
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/workflow-settings`, {
          method: "PUT",
          cookie: t.admin.cookie,
          body: { allowDetach: false },
        }),
      ),
    );
    await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/templates/${tpl.id}`, {
          method: "DELETE",
          cookie: t.admin.cookie,
        }),
      ),
    );
  });
});
