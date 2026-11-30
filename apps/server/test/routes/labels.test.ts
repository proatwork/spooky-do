/**
 * Feature 009 User Stories 1 and 2: labels (spec FR-001–FR-008, contracts "Labels"). Labels
 * belong to the workspace, names collide ignoring case, limits hold under concurrency, changes
 * are recorded with the name they had, and nobody is notified.
 */

import { env } from "cloudflare:workers";
import { MAX_LABELS_PER_TASK, MAX_LABELS_PER_WORKSPACE } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { newId } from "../../src/lib/ids";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { openLive } from "../support/live";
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

interface ApiLabel {
  id: string;
  name: string;
  color: string;
  taskCount?: number;
}

const labelsPath = (t: Team) => `/api/workspaces/${t.workspaceId}/labels`;
const taskLabelPath = (t: Team, ref: string, labelId: string) =>
  `/api/workspaces/${t.workspaceId}/tasks/${ref}/labels/${labelId}`;

async function newLabel(t: Team, name: string, as: TestUser = t.member, color?: string) {
  const res = await call(
    req(labelsPath(t), { method: "POST", cookie: as.cookie, body: { name, color } }),
  );
  const body = res.status === 201 ? null : await res.clone().text();
  return {
    res,
    body,
    label: res.status === 201 ? (await json<{ label: ApiLabel }>(res.clone())).label : null,
  };
}

async function label(t: Team, name: string, color?: string): Promise<ApiLabel> {
  const { res, body, label } = await newLabel(t, name, t.member, color);
  expect(res.status, body ?? "").toBe(201);
  return label as ApiLabel;
}

const attach = (t: Team, ref: string, labelId: string, as: TestUser = t.member) =>
  call(req(taskLabelPath(t, ref, labelId), { method: "PUT", cookie: as.cookie }));
const detach = (t: Team, ref: string, labelId: string, as: TestUser = t.member) =>
  call(req(taskLabelPath(t, ref, labelId), { method: "DELETE", cookie: as.cookie }));

async function listLabels(t: Team, as: TestUser = t.member): Promise<ApiLabel[]> {
  const res = await call(req(labelsPath(t), { cookie: as.cookie }));
  expect(res.status).toBe(200);
  return (await json<{ labels: ApiLabel[] }>(res)).labels;
}

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Login fails" });
  return { t, project, task };
}

describe("labels", () => {
  it("are created by members, listed by name with use counts, and default to neutral", async () => {
    const { t, task } = await setup();
    const bug = await label(t, "  Bug ");
    expect(bug).toMatchObject({ name: "Bug", color: "neutral" });
    await label(t, "Design", "teal");
    await attach(t, task.ref, bug.id);
    const labels = await listLabels(t, t.viewer);
    expect(labels.map((l) => [l.name, l.color, l.taskCount])).toEqual([
      ["Bug", "neutral", 1],
      ["Design", "teal", 0],
    ]);
  });

  it("refuse a name already used in the workspace, in any letter case or form", async () => {
    const t = await team();
    const other = await team();
    await label(t, "Bug");
    for (const name of ["bug", "BUG", "ＢＵＧ"]) {
      const { res } = await newLabel(t, name);
      expect(res.status, name).toBe(409);
      expect((await json<{ code: string }>(res)).code).toBe("LABEL_NAME_TAKEN");
    }
    // Another workspace has its own labels.
    await label(other, "Bug");
    const design = await label(t, "Design");
    const rename = await call(
      req(`${labelsPath(t)}/${design.id}`, {
        method: "PATCH",
        cookie: t.member.cookie,
        body: { name: "bug" },
      }),
    );
    expect(rename.status).toBe(409);
    expect((await json<{ code: string }>(rename)).code).toBe("LABEL_NAME_TAKEN");
  });

  it("refuse bad names and colours, and writes from viewers", async () => {
    const t = await team();
    for (const body of [{ name: "" }, { name: "x".repeat(41) }, { name: "Bug", color: "red" }]) {
      const res = await call(req(labelsPath(t), { method: "POST", cookie: t.member.cookie, body }));
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect((await newLabel(t, "Bug", t.viewer)).res.status).toBe(403);
    expect((await call(req(labelsPath(t), { cookie: t.outsider.cookie }))).status).toBe(404);
  });

  it("stop at 200 per workspace, even when created at the same time", async () => {
    const t = await team();
    const now = Date.now();
    await env.DB.batch(
      Array.from({ length: MAX_LABELS_PER_WORKSPACE - 2 }, (_, i) =>
        env.DB.prepare(
          "insert into label (id, workspace_id, name, name_key, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)",
        ).bind(newId(), t.workspaceId, `L${i}`, `l${i}`, t.admin.id, now, now),
      ),
    );
    const results = await Promise.all(
      ["A", "B", "C", "D"].map((name) => newLabel(t, name).then((r) => r.res)),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 409, 409]);
    const refused = results.find((r) => r.status === 409);
    expect((await json<{ code: string }>(refused as Response)).code).toBe("LABEL_LIMIT");
    expect((await listLabels(t)).length).toBe(MAX_LABELS_PER_WORKSPACE);
  });
});

describe("labels on tasks", () => {
  it("are added and removed by members, recorded with the name they had, without notifying", async () => {
    const { t, project, task } = await setup();
    const bug = await label(t, "Bug", "rose");
    const added = await attach(t, task.ref, bug.id);
    expect(added.status).toBe(200);
    expect((await json<{ task: { labelIds: string[] } }>(added)).task.labelIds).toEqual([bug.id]);
    // Adding again changes nothing.
    expect((await attach(t, task.ref, bug.id)).status).toBe(200);

    const cards = await columnTasks(t, project.key, task.columnId);
    expect((cards[0] as unknown as { labelIds: string[] }).labelIds).toEqual([bug.id]);

    await call(
      req(`${labelsPath(t)}/${bug.id}`, {
        method: "PATCH",
        cookie: t.member.cookie,
        body: { name: "Defect" },
      }),
    );
    expect((await detach(t, task.ref, bug.id)).status).toBe(200);
    expect((await detach(t, task.ref, bug.id)).status).toBe(200);

    const events = (await changeEvents(task.id)).filter((e) => e.action.startsWith("label."));
    expect(events.map((e) => [e.action, JSON.parse(e.changes as string).name])).toEqual([
      ["label.attached", "Bug"],
      ["label.detached", "Defect"],
    ]);
    await settle();
    for (const person of [t.admin, t.member, t.viewer]) {
      expect(await notificationsOf(person.id), person.id).toEqual([]);
    }
  });

  it("show in the timeline with the name at the time", async () => {
    const { t, task } = await setup();
    const bug = await label(t, "Bug");
    await attach(t, task.ref, bug.id);
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
        cookie: t.viewer.cookie,
      }),
    );
    const page = await json<{ items: { action: string; changes: { name: string } }[] }>(res);
    expect(page.items.find((i) => i.action === "label.attached")?.changes.name).toBe("Bug");
  });

  it("are refused for viewers, other workspaces' labels and tasks, and archived projects", async () => {
    const { t, project, task } = await setup();
    const other = await team();
    const bug = await label(t, "Bug");
    const foreign = await label(other, "Bug");
    expect((await attach(t, task.ref, bug.id, t.viewer)).status).toBe(403);
    expect((await attach(t, task.ref, foreign.id)).status).toBe(404);
    expect((await attach(t, task.ref, "nope")).status).toBe(404);
    expect((await attach(t, task.ref, bug.id, t.outsider)).status).toBe(404);
    const archive = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/archive`, {
        method: "POST",
        cookie: t.admin.cookie,
        body: {},
      }),
    );
    expect(archive.status).toBe(200);
    const refused = await attach(t, task.ref, bug.id);
    expect(refused.status).toBe(409);
    expect((await json<{ code: string }>(refused)).code).toBe("PROJECT_ARCHIVED");
  });

  it("stop at 20 per task, even when added at the same time", async () => {
    const { t, task } = await setup();
    const labels = await Promise.all(
      Array.from({ length: MAX_LABELS_PER_TASK + 2 }, (_, i) => label(t, `L${i}`)),
    );
    for (const l of labels.slice(0, MAX_LABELS_PER_TASK - 1)) {
      expect((await attach(t, task.ref, l.id)).status).toBe(200);
    }
    const last = await Promise.all(
      labels.slice(MAX_LABELS_PER_TASK - 1).map((l) => attach(t, task.ref, l.id)),
    );
    expect(last.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const refused = last.find((r) => r.status === 409) as Response;
    expect((await json<{ code: string }>(refused)).code).toBe("TASK_LABEL_LIMIT");
  });

  it("belong to each subtask on its own", async () => {
    const { t, project, task } = await setup();
    const child = await createTask(t, project.key, { title: "Child", parent: task.ref });
    const bug = await label(t, "Bug");
    await attach(t, child.ref, bug.id);
    const parent = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, { cookie: t.member.cookie }),
    );
    expect((await json<{ task: { labelIds: string[] } }>(parent)).task.labelIds).toEqual([]);
  });

  it("tell people watching the board", async () => {
    const { t, project, task } = await setup();
    const bug = await label(t, "Bug");
    const watcher = await openLive(t.viewer.cookie, `/ws/project/${t.workspaceId}/${project.id}`);
    await attach(t, task.ref, bug.id);
    expect(await watcher.next()).toMatchObject({ type: "TASK_UPDATED", ref: task.ref });
  });
});

describe("deleting labels", () => {
  it("is for admins, takes the label off every task, and is audited", async () => {
    const { t, project, task } = await setup();
    const second = await createTask(t, project.key, { title: "Second" });
    const bug = await label(t, "Bug");
    await attach(t, task.ref, bug.id);
    await attach(t, second.ref, bug.id);
    const path = `${labelsPath(t)}/${bug.id}`;
    expect((await call(req(path, { method: "DELETE", cookie: t.member.cookie }))).status).toBe(403);
    const res = await call(req(path, { method: "DELETE", cookie: t.admin.cookie }));
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ removedFrom: 2 });
    expect(await listLabels(t)).toEqual([]);
    const read = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, { cookie: t.member.cookie }),
    );
    expect((await json<{ task: { labelIds: string[] } }>(read)).task.labelIds).toEqual([]);
    const audit = await env.DB.prepare(
      "select action, target_type, workspace_id, details from audit_log_entry where target_id = ?",
    )
      .bind(bug.id)
      .first();
    expect(audit).toMatchObject({
      action: "label.deleted",
      target_type: "label",
      workspace_id: t.workspaceId,
    });
    // The task's history keeps the name.
    const events = (await changeEvents(task.id)).filter((e) => e.action === "label.attached");
    expect(JSON.parse(events[0]?.changes as string).name).toBe("Bug");
    expect((await call(req(path, { method: "DELETE", cookie: t.admin.cookie }))).status).toBe(404);
  });

  it("counts only live tasks in the list", async () => {
    const { t, project, task } = await setup();
    const bug = await label(t, "Bug");
    await attach(t, task.ref, bug.id);
    const archive = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archive.status).toBe(200);
    expect((await listLabels(t))[0]?.taskCount).toBe(0);
    void project;
  });
});

describe("label budgets", () => {
  it("stay within budget: list 3, create, rename and delete 4, add and remove 5", async () => {
    const { t, task } = await setup();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.admin.cookie }));
    await expectBudget(counter, 3, () =>
      run(req(`/api/workspaces/${t.workspaceId}/labels`, { cookie: t.admin.cookie })),
    );
    const created = await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/labels`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { name: "Bug" },
        }),
      ),
    );
    const { label: bug } = await json<{ label: ApiLabel }>(created);
    await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/labels/${bug.id}`, {
          method: "PATCH",
          cookie: t.admin.cookie,
          body: { color: "teal" },
        }),
      ),
    );
    const path = `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/labels/${bug.id}`;
    expect(
      (
        await expectBudget(counter, 5, () =>
          run(req(path, { method: "PUT", cookie: t.admin.cookie })),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await expectBudget(counter, 5, () =>
          run(req(path, { method: "DELETE", cookie: t.admin.cookie })),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await expectBudget(counter, 4, () =>
          run(
            req(`/api/workspaces/${t.workspaceId}/labels/${bug.id}`, {
              method: "DELETE",
              cookie: t.admin.cookie,
            }),
          ),
        )
      ).status,
    ).toBe(200);
  });
});
