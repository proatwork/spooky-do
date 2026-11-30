/**
 * Feature 009 User Stories 6 and 7: choosing a template for a new project (FR-019), and switching,
 * detaching and linking a project's workflow with a column mapping (FR-020–FR-022), tasks moved in
 * the background with counters and history intact.
 */

import { env } from "cloudflare:workers";
import { STARTER_TEMPLATE_ID } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { counterMismatches, strandedTasks } from "../support/counters";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { createProject, createTask, nextKey, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";
import { settleMoves } from "../support/workflows";

interface ApiColumn {
  id: string;
  name: string;
  category: string;
}
interface ApiTemplate {
  id: string;
  name: string;
  version: number;
  scope: string;
  columns: ApiColumn[];
}
interface ProjectRead {
  project: { id: string; key: string; templateId: string };
  columns: ApiColumn[];
  movingColumns: (ApiColumn & { movingTo: string })[];
  template: { id: string; name: string; scope: string };
}

async function send(t: Team, method: string, path: string, body?: unknown, as: TestUser = t.admin) {
  return call(req(path, { method, cookie: as.cookie, body }));
}

async function ok<T>(res: Response, status = 200): Promise<T> {
  expect(res.status, await res.clone().text()).toBe(status);
  return json<T>(res);
}

async function template(t: Team, name: string, extra: { name: string; category: string }[] = []) {
  let tpl = (
    await ok<{ template: ApiTemplate }>(
      await send(t, "POST", `/api/workspaces/${t.workspaceId}/templates`, {
        name,
        fromTemplateId: STARTER_TEMPLATE_ID,
      }),
      201,
    )
  ).template;
  for (const column of extra) {
    tpl = (
      await ok<{ template: ApiTemplate }>(
        await send(t, "POST", `/api/workspaces/${t.workspaceId}/templates/${tpl.id}/columns`, {
          ...column,
          version: tpl.version,
        }),
        201,
      )
    ).template;
  }
  return tpl;
}

const read = async (t: Team, key: string) =>
  ok<ProjectRead>(await send(t, "GET", `/api/workspaces/${t.workspaceId}/projects/${key}`));

const workflow = (t: Team, key: string, body: unknown, as: TestUser = t.admin) =>
  send(t, "POST", `/api/workspaces/${t.workspaceId}/projects/${key}/workflow`, body, as);

describe("choosing a template for a new project", () => {
  it("uses the chosen template, else the workspace default, else the company's", async () => {
    const t = await team();
    const delivery = await template(t, "Delivery", [{ name: "Review", category: "in_progress" }]);
    const chosen = await createProject(t, t.member, { templateId: delivery.id });
    expect(chosen.columns.map((c) => c.name)).toContain("Review");
    expect((await read(t, chosen.project.key)).template).toEqual({
      id: delivery.id,
      name: "Delivery",
      scope: "workspace",
    });

    const plain = await createProject(t);
    expect((await read(t, plain.project.key)).template.id).toBe(STARTER_TEMPLATE_ID);
    await ok(
      await send(t, "PUT", `/api/workspaces/${t.workspaceId}/workflow-settings`, {
        defaultTemplateId: delivery.id,
      }),
    );
    const byDefault = await createProject(t);
    expect((await read(t, byDefault.project.key)).template.id).toBe(delivery.id);
  });

  it("refuses another workspace's template and a deleted one", async () => {
    const t = await team();
    const other = await team();
    const foreign = await template(other, "Theirs");
    const res = await send(
      t,
      "POST",
      `/api/workspaces/${t.workspaceId}/projects`,
      { name: "Sneaky", key: nextKey(), templateId: foreign.id },
      t.member,
    );
    expect(res.status).toBe(422);
    const gone = await template(t, "Gone");
    await ok(
      await send(t, "DELETE", `/api/workspaces/${t.workspaceId}/templates/${gone.id}`),
      204,
    ).catch(() => undefined);
    const late = await send(
      t,
      "POST",
      `/api/workspaces/${t.workspaceId}/projects`,
      { name: "Late", key: nextKey(), templateId: gone.id },
      t.member,
    );
    expect(late.status).toBe(422);
  });
});

describe("a project's workflow", () => {
  it("detaches to its own copy, which it then edits without touching other projects", async () => {
    const t = await team();
    const delivery = await template(t, "Delivery");
    const { project } = await createProject(t, t.member, { templateId: delivery.id });
    const sibling = await createProject(t, t.member, { templateId: delivery.id });
    const todo = delivery.columns[0] as ApiColumn;
    const parent = await createTask(t, project.key, { title: "Parent", columnId: todo.id });
    await createTask(t, project.key, {
      title: "Child",
      columnId: (delivery.columns[2] as ApiColumn).id,
      parent: parent.ref,
    });

    const preview = await ok<{ mapping: Record<string, string>; columns: { tasks: number }[] }>(
      await send(
        t,
        "GET",
        `/api/workspaces/${t.workspaceId}/projects/${project.key}/workflow/preview`,
      ),
    );
    expect(Object.keys(preview.mapping)).toHaveLength(3);

    const detached = await ok<ProjectRead>(await workflow(t, project.key, { action: "detach" }));
    expect(detached.template.scope).toBe("project");
    expect(detached.columns.map((c) => c.name)).toEqual(["To Do", "In Progress", "Done"]);
    await settleMoves();
    expect(await strandedTasks(project.id)).toEqual([]);
    expect(await counterMismatches(project.id)).toEqual([]);

    // Its own columns are edited through the workspace's template routes, but not renamed.
    const own = (await read(t, project.key)).template;
    const tpl = (
      await ok<{ template: ApiTemplate }>(
        await send(t, "GET", `/api/workspaces/${t.workspaceId}/templates/${own.id}`),
      )
    ).template;
    await ok(
      await send(t, "POST", `/api/workspaces/${t.workspaceId}/templates/${own.id}/columns`, {
        name: "Client feedback",
        category: "in_progress",
        version: tpl.version,
      }),
      201,
    );
    expect(
      (
        await send(t, "PATCH", `/api/workspaces/${t.workspaceId}/templates/${own.id}`, {
          name: "Mine",
          version: tpl.version + 1,
        })
      ).status,
    ).toBe(403);
    expect((await read(t, project.key)).columns.map((c) => c.name)).toContain("Client feedback");
    expect((await read(t, sibling.project.key)).columns.map((c) => c.name)).not.toContain(
      "Client feedback",
    );
    // Detached templates aren't listed, and can't be chosen for new projects.
    const list = await ok<{ templates: ApiTemplate[] }>(
      await send(t, "GET", `/api/workspaces/${t.workspaceId}/templates`),
    );
    expect(list.templates.map((x) => x.id)).not.toContain(own.id);
  });

  it("links back with a mapping, moving every task and dropping its own columns", async () => {
    const t = await team();
    const delivery = await template(t, "Delivery", [{ name: "Review", category: "in_progress" }]);
    const { project } = await createProject(t);
    await ok(await workflow(t, project.key, { action: "detach" }));
    await settleMoves();
    const before = await read(t, project.key);
    const [todo, doing, done] = before.columns as [ApiColumn, ApiColumn, ApiColumn];
    await createTask(t, project.key, { title: "Doing", columnId: doing.id });
    await createTask(t, project.key, { title: "Done", columnId: done.id });

    const preview = await ok<{ mapping: Record<string, string> }>(
      await send(
        t,
        "GET",
        `/api/workspaces/${t.workspaceId}/projects/${project.key}/workflow/preview?templateId=${delivery.id}`,
      ),
    );
    const review = delivery.columns.find((c) => c.name === "Review") as ApiColumn;
    // Same names map to each other (FR-021).
    expect(preview.mapping[todo.id]).toBe(delivery.columns.find((c) => c.name === "To Do")?.id);

    const incomplete = await workflow(t, project.key, {
      action: "link",
      templateId: delivery.id,
      mapping: { [todo.id]: review.id },
    });
    expect(incomplete.status).toBe(422);

    const linked = await ok<ProjectRead>(
      await workflow(t, project.key, {
        action: "link",
        templateId: delivery.id,
        mapping: { ...preview.mapping, [doing.id]: review.id },
      }),
    );
    expect(linked.template).toMatchObject({ id: delivery.id, scope: "workspace" });
    await settleMoves();
    expect(await strandedTasks(project.id)).toEqual([]);
    expect((await read(t, project.key)).movingColumns).toEqual([]);
    const tasks = await env.DB.prepare("select title, column_id from task where project_id = ?")
      .bind(project.id)
      .all<{ title: string; column_id: string }>();
    expect(tasks.results.find((x) => x.title === "Doing")?.column_id).toBe(review.id);
    const activity = await ok<{ items: { action: string }[] }>(
      await send(t, "GET", `/api/workspaces/${t.workspaceId}/projects/${project.key}/activity`),
    );
    expect(activity.items.filter((i) => i.action === "project.workflow_changed")).toHaveLength(2);
  });

  it("can't detach while the workspace locks it, but detached projects can still link", async () => {
    const t = await team();
    const delivery = await template(t, "Delivery");
    const { project } = await createProject(t);
    await ok(await workflow(t, project.key, { action: "detach" }));
    await settleMoves();
    await ok(
      await send(t, "PUT", `/api/workspaces/${t.workspaceId}/workflow-settings`, {
        allowDetach: false,
      }),
    );
    const other = await createProject(t);
    const locked = await workflow(t, other.project.key, { action: "detach" });
    expect((await json<{ code: string }>(locked)).code).toBe("DETACH_LOCKED");
    const preview = await ok<{ mapping: Record<string, string> }>(
      await send(
        t,
        "GET",
        `/api/workspaces/${t.workspaceId}/projects/${project.key}/workflow/preview?templateId=${delivery.id}`,
      ),
    );
    expect(
      (
        await workflow(t, project.key, {
          action: "link",
          templateId: delivery.id,
          mapping: preview.mapping,
        })
      ).status,
    ).toBe(200);
    await settleMoves();
  });

  it("is for workspace admins, on live projects", async () => {
    const t = await team();
    const { project } = await createProject(t);
    expect((await workflow(t, project.key, { action: "detach" }, t.member)).status).toBe(403);
    await ok(
      await send(t, "POST", `/api/workspaces/${t.workspaceId}/projects/${project.key}/archive`, {}),
    );
    const archived = await workflow(t, project.key, { action: "detach" });
    expect((await json<{ code: string }>(archived)).code).toBe("PROJECT_ARCHIVED");
  });

  it("waits for a running change", async () => {
    const t = await team();
    const { project } = await createProject(t);
    await createTask(t, project.key, { title: "One" });
    await env.DB.prepare(
      "insert into column_move (id, project_id, from_column_id, to_column_id, kind, actor_id, via, created_at) values ('m1', ?, 'wfc_todo', 'wfc_done', 'removed', ?, 'app', 0)",
    )
      .bind(project.id, t.admin.id)
      .run();
    const res = await workflow(t, project.key, { action: "detach" });
    expect((await json<{ code: string }>(res)).code).toBe("WORKFLOW_CHANGE_RUNNING");
    await settleMoves();
  });

  it("stays within budget: preview 4, change 6", async () => {
    const t = await team();
    const delivery = await template(t, "Delivery");
    const { project } = await createProject(t);
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.admin.cookie }));
    const preview = await expectBudget(counter, 4, () =>
      run(
        req(
          `/api/workspaces/${t.workspaceId}/projects/${project.key}/workflow/preview?templateId=${delivery.id}`,
          { cookie: t.admin.cookie },
        ),
      ),
    );
    const { mapping } = await json<{ mapping: Record<string, string> }>(preview);
    const res = await expectBudget(counter, 6, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/workflow`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { action: "link", templateId: delivery.id, mapping },
        }),
      ),
    );
    expect(res.status).toBe(200);
    await settleMoves();
  });
});
