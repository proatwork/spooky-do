/**
 * Feature 009 research R5, R8, R9: the `ppm-workflow` jobs. Moves keep counters right through
 * archived subtrees and archived projects, never count a task twice when someone moves it at the
 * same time, re-enqueue after a message's worth of chunks, and are woken by the cron when a
 * message was lost. Announcements reach every linked project, a page at a time.
 */

import { env } from "cloudflare:workers";
import { WORKFLOW_ANNOUNCE_PAGE, WORKFLOW_MAX_CHUNKS, WORKFLOW_MOVE_CHUNK } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { runAnnounce, runMoves, sweepMoves, type WorkflowJob } from "../../src/jobs/workflow";
import { processChunk } from "../../src/repositories/workflow-moves";
import { counterMismatches, strandedTasks } from "../support/counters";
import { call, req } from "../support/fixtures";
import { openLive } from "../support/live";
import { createProject, createTask, team } from "../support/projects";
import {
  linkProject,
  pendingMove,
  removeColumnRow,
  seedTemplate,
  settleMoves,
} from "../support/workflows";

function fakeQueue() {
  const sent: WorkflowJob[] = [];
  return {
    sent,
    binding: {
      send: async (m: WorkflowJob) => void sent.push(m),
      sendBatch: async (ms: { body: WorkflowJob }[]) => void sent.push(...ms.map((m) => m.body)),
    },
  };
}

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const template = await seedTemplate(t.workspaceId, [
    { name: "To Do", category: "todo" },
    { name: "Doing", category: "in_progress" },
    { name: "Done", category: "done" },
  ]);
  await linkProject(project.id, template.id);
  const [todo, doing, done] = template.columns as [
    (typeof template.columns)[0],
    (typeof template.columns)[0],
    (typeof template.columns)[0],
  ];
  return { t, project, template, todo, doing, done };
}

const archive = (t: Awaited<ReturnType<typeof team>>, ref: string) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/archive`, {
      method: "POST",
      cookie: t.member.cookie,
      body: {},
    }),
  );

describe("moves", () => {
  it("keep counters right through live, archived and separately archived subtrees", async () => {
    const { t, project, todo, doing, done } = await setup();
    const root = await createTask(t, project.key, { title: "Root", columnId: todo.id });
    const mid = await createTask(t, project.key, {
      title: "Mid",
      columnId: doing.id,
      parent: root.ref,
    });
    await createTask(t, project.key, { title: "Leaf", columnId: doing.id, parent: mid.ref });
    const solo = await createTask(t, project.key, {
      title: "Solo",
      columnId: doing.id,
      parent: root.ref,
    });
    // Solo archived on its own first, then Mid's subtree.
    expect((await archive(t, solo.ref)).status).toBe(200);
    expect((await archive(t, mid.ref)).status).toBe(200);
    await removeColumnRow(doing.id, done.id);
    await pendingMove(project.id, doing.id, done.id, t.admin.id);
    await settleMoves();
    expect(await counterMismatches(project.id)).toEqual([]);
    expect(await strandedTasks(project.id)).toEqual([]);
  });

  it("move tasks of archived projects too", async () => {
    const { t, project, doing, done } = await setup();
    await createTask(t, project.key, { title: "Old", columnId: doing.id });
    const res = await call(
      req(`/api/workspaces/${t.workspaceId}/projects/${project.key}/archive`, {
        method: "POST",
        cookie: t.admin.cookie,
        body: {},
      }),
    );
    expect(res.status).toBe(200);
    await removeColumnRow(doing.id, done.id);
    await pendingMove(project.id, doing.id, done.id, t.admin.id);
    await settleMoves();
    expect(await strandedTasks(project.id)).toEqual([]);
  });

  it("skip a task someone moved meanwhile, without counting it twice", async () => {
    const { t, project, todo, doing } = await setup();
    const parent = await createTask(t, project.key, { title: "Parent", columnId: todo.id });
    const child = await createTask(t, project.key, {
      title: "Child",
      columnId: doing.id,
      parent: parent.ref,
    });
    // A category re-map of Doing to done is queued...
    await env.DB.prepare("update workflow_column set category = 'done' where id = ?")
      .bind(doing.id)
      .run();
    await pendingMove(project.id, doing.id, doing.id, t.admin.id, "category");
    // ...and before it runs, the child is reordered within Doing by hand: its category was read as
    // in_progress, so this move must not count it, and the worker then counts it once.
    const reorder = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${child.ref}/move`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { columnId: doing.id },
      }),
    );
    expect(reorder.status).toBe(200);
    await settleMoves();
    expect(await counterMismatches(project.id)).toEqual([]);
    expect(await strandedTasks(project.id)).toEqual([]);
  });

  it("finish a project's move by dropping its row and telling the board", async () => {
    const { t, project, doing, done } = await setup();
    await createTask(t, project.key, { title: "One", columnId: doing.id });
    await removeColumnRow(doing.id, done.id);
    await pendingMove(project.id, doing.id, done.id, t.admin.id);
    const watcher = await openLive(t.viewer.cookie, `/ws/project/${t.workspaceId}/${project.id}`);
    const queue = fakeQueue();
    await runMoves({ ...env, WORKFLOW_QUEUE: queue.binding } as unknown as Env, () => Date.now());
    expect(await watcher.next()).toMatchObject({ type: "WORKFLOW_CHANGED", projectId: project.id });
    const left = await env.DB.prepare("select count(*) as n from column_move").first<{
      n: number;
    }>();
    expect(left?.n).toBe(0);
    expect(queue.sent).toEqual([]);
  });

  it("send themselves again after a message's worth of chunks", async () => {
    const { t, project, todo, done } = await setup();
    const tasks = WORKFLOW_MOVE_CHUNK * WORKFLOW_MAX_CHUNKS + 1;
    await env.DB.prepare(
      `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${tasks})
       insert into task (id, workspace_id, project_id, number, title, column_id, status_category,
         rank, created_by, updated_by, created_at, updated_at)
       select 'bulk' || printf('%028d', i), ?1, ?2, 1000 + i, 'Bulk ' || i, ?3, 'todo',
         'a' || printf('%06d', i), ?4, ?4, 0, 0 from k`,
    )
      .bind(t.workspaceId, project.id, todo.id, t.admin.id)
      .run();
    await removeColumnRow(todo.id, done.id);
    await pendingMove(project.id, todo.id, done.id, t.admin.id);
    const queue = fakeQueue();
    const chunks = await runMoves({ ...env, WORKFLOW_QUEUE: queue.binding } as unknown as Env, () =>
      Date.now(),
    );
    expect(chunks).toBe(WORKFLOW_MAX_CHUNKS);
    expect(queue.sent).toEqual([{ kind: "move" }]);
    await settleMoves();
    expect(await strandedTasks(project.id)).toEqual([]);
  });

  it("are woken by the cron when a move has waited", async () => {
    const { t, project, doing, done } = await setup();
    await createTask(t, project.key, { title: "One", columnId: doing.id });
    await pendingMove(project.id, doing.id, done.id, t.admin.id);
    const queue = fakeQueue();
    const workerEnv = { ...env, WORKFLOW_QUEUE: queue.binding } as unknown as Env;
    await sweepMoves(workerEnv, Date.now());
    expect(queue.sent).toEqual([]);
    await sweepMoves(workerEnv, Date.now() + 61_000);
    expect(queue.sent).toEqual([{ kind: "move" }]);
    await settleMoves();
  });

  it("are idle when there's nothing to do", async () => {
    expect(await processChunk(env.DB, Date.now())).toEqual({ kind: "idle" });
  });
});

describe("announcements", () => {
  it("tell every linked project, a page per step", async () => {
    const { t, project, template } = await setup();
    await env.DB.prepare(
      `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${WORKFLOW_ANNOUNCE_PAGE})
       insert into project (id, workspace_id, key, name, template_id, created_by, created_at, updated_at)
       select 'ann' || printf('%029d', i), ?1, 'A' || printf('%05d', i), 'Linked ' || i, ?2, ?3, 0, 0 from k`,
    )
      .bind(t.workspaceId, template.id, t.admin.id)
      .run();
    const watcher = await openLive(t.viewer.cookie, `/ws/project/${t.workspaceId}/${project.id}`);
    const queue = fakeQueue();
    const workerEnv = { ...env, WORKFLOW_QUEUE: queue.binding } as unknown as Env;
    const first = await runAnnounce(workerEnv, {
      kind: "announce",
      templateId: template.id,
      after: null,
    });
    expect(first).toBe(WORKFLOW_ANNOUNCE_PAGE);
    expect(queue.sent).toHaveLength(1);
    const next = queue.sent[0] as Extract<WorkflowJob, { kind: "announce" }>;
    const second = await runAnnounce(workerEnv, next);
    expect(second).toBe(1);
    expect(queue.sent).toHaveLength(1);
    expect(await watcher.next()).toMatchObject({ type: "WORKFLOW_CHANGED", projectId: project.id });
  });
});
