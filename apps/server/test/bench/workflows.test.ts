/**
 * Feature 009 at the spec's defined size (Performance and Query Budget, SC-003): removing a column
 * that holds 10,000 tasks, a fifth of them subtasks, drains in bounded chunks well inside 5
 * minutes and leaves every counter right; a template on 2,000 projects is announced in pages.
 */

import { env } from "cloudflare:workers";
import { WORKFLOW_ANNOUNCE_PAGE, WORKFLOW_MAX_CHUNKS, WORKFLOW_MOVE_CHUNK } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { runAnnounce, runMoves, type WorkflowJob } from "../../src/jobs/workflow";
import { counterMismatches, strandedTasks } from "../support/counters";
import { createProject, team } from "../support/projects";
import { linkProject, pendingMove, removeColumnRow, seedTemplate } from "../support/workflows";

const TASKS = 10_000;
const PARENTS = 2_000;
const PROJECTS = 2_000;
/** Spec "Performance and Query Budget": moving 10,000 tasks finishes within 5 minutes. */
const REMAP_LIMIT_MS = 5 * 60_000;
/** Seeding thousands of rows takes a while when the whole suite runs at once. */
const BENCH_TIMEOUT_MS = 120_000;

function fakeQueue() {
  const sent: WorkflowJob[] = [];
  return {
    sent,
    binding: { send: async (m: WorkflowJob) => void sent.push(m), sendBatch: async () => {} },
  };
}

describe("workflows at the defined size", () => {
  it(
    "moves 10,000 tasks out of a removed column in bounded messages, counters intact",
    async () => {
      const t = await team();
      const { project } = await createProject(t);
      const tpl = await seedTemplate(t.workspaceId, [
        { name: "Doing", category: "in_progress" },
        { name: "Done", category: "done" },
      ]);
      await linkProject(project.id, tpl.id);
      const [doing, done] = tpl.columns as unknown as [{ id: string }, { id: string }];
      // 2,000 parents in Done, each with 4 subtasks in Doing (8,000), plus 0 more: 10,000 in all.
      await env.DB.batch([
        env.DB.prepare(
          `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${PARENTS})
         insert into task (id, workspace_id, project_id, number, title, column_id, status_category,
           rank, descendant_count, descendant_done_count, created_by, updated_by, created_at, updated_at)
         select 'par' || printf('%029d', i), ?1, ?2, i, 'Parent ' || i, ?3, 'done',
           'd' || printf('%04d', i), 4, 0, ?4, ?4, 0, 0 from k`,
        ).bind(t.workspaceId, project.id, done.id, t.admin.id),
        env.DB.prepare(
          `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${TASKS - PARENTS})
         insert into task (id, workspace_id, project_id, number, title, column_id, status_category,
           rank, parent_id, depth, created_by, updated_by, created_at, updated_at)
         select 'sub' || printf('%029d', i), ?1, ?2, ${PARENTS} + i, 'Sub ' || i, ?3, 'in_progress',
           'd' || printf('%04d', i), 'par' || printf('%029d', ((i - 1) / 4) + 1), 2, ?4, ?4, 0, 0
         from k`,
        ).bind(t.workspaceId, project.id, doing.id, t.admin.id),
      ]);
      expect(await counterMismatches(project.id)).toEqual([]);

      await removeColumnRow(doing.id, done.id);
      await pendingMove(project.id, doing.id, done.id, t.admin.id);
      const queue = fakeQueue();
      const workerEnv = { ...env, WORKFLOW_QUEUE: queue.binding } as unknown as Env;
      const started = performance.now();
      let messages = 0;
      for (;;) {
        queue.sent.length = 0;
        const chunks = await runMoves(workerEnv, () => Date.now());
        messages++;
        expect(chunks).toBeLessThanOrEqual(WORKFLOW_MAX_CHUNKS);
        if (queue.sent.length === 0) break;
        expect(messages).toBeLessThan(TASKS / WORKFLOW_MOVE_CHUNK);
      }
      const elapsed = performance.now() - started;
      console.log(
        JSON.stringify({ tasks: TASKS - PARENTS, messages, remapMs: Math.round(elapsed) }),
      );
      expect(elapsed).toBeLessThan(REMAP_LIMIT_MS);
      expect(await strandedTasks(project.id)).toEqual([]);
      expect(await counterMismatches(project.id)).toEqual([]);
      const events = await env.DB.prepare(
        "select count(*) as n from change_event where action = 'task.moved' and project_id = ?",
      )
        .bind(project.id)
        .first<{ n: number }>();
      expect(events?.n).toBe(TASKS - PARENTS);
    },
    BENCH_TIMEOUT_MS,
  );

  it(
    "announces a template on 2,000 projects a page at a time",
    async () => {
      const t = await team();
      const tpl = await seedTemplate(null, [{ name: "To Do", category: "todo" }], "Everywhere");
      await env.DB.prepare(
        `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${PROJECTS})
       insert into project (id, workspace_id, key, name, template_id, created_by, created_at, updated_at)
       select 'bp' || printf('%030d', i), ?1, 'B' || printf('%05d', i), 'Bench ' || i, ?2, ?3, 0, 0
       from k`,
      )
        .bind(t.workspaceId, tpl.id, t.admin.id)
        .run();
      const queue = fakeQueue();
      const workerEnv = { ...env, WORKFLOW_QUEUE: queue.binding } as unknown as Env;
      let job: WorkflowJob = { kind: "announce", templateId: tpl.id, after: null };
      let told = 0;
      let steps = 0;
      const started = performance.now();
      for (;;) {
        queue.sent.length = 0;
        told += await runAnnounce(workerEnv, job as Extract<WorkflowJob, { kind: "announce" }>);
        steps++;
        const next = queue.sent[0];
        if (!next) break;
        job = next;
      }
      console.log(
        JSON.stringify({
          projects: PROJECTS,
          steps,
          announceMs: Math.round(performance.now() - started),
        }),
      );
      expect(told).toBe(PROJECTS);
      expect(steps).toBe(PROJECTS / WORKFLOW_ANNOUNCE_PAGE + 1);
    },
    BENCH_TIMEOUT_MS,
  );
});
