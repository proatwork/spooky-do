/**
 * Feature 010 at the spec's defined size (SC-002, constitution XV "Speed"): a project of 10,000
 * tasks and 50,000 comments answers a search in under 200 ms, and global search in under 300 ms.
 * Timed in workerd with local D1, so a guard against regressions, not a production number.
 */

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { searchTasks } from "../../src/repositories/search";
import { createProject, team } from "../support/projects";

const TASKS = 10_000;
const COMMENTS = 50_000;
const PROJECT_LIMIT_MS = 200;
const GLOBAL_LIMIT_MS = 300;
const SEED_TIMEOUT_MS = 180_000;
const WORDS = [
  "laptop",
  "invoice",
  "onboarding",
  "budget",
  "release",
  "design",
  "review",
  "vendor",
];

describe("search at the defined size", () => {
  it(
    "answers project and global searches within their limits",
    async () => {
      const t = await team();
      const { project, columns } = await createProject(t);
      const todo = columns[0]?.id as string;
      const words = JSON.stringify(WORDS);
      await env.DB.prepare(
        `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${TASKS})
         insert into task (id, workspace_id, project_id, number, title, description, column_id,
           status_category, rank, priority, created_by, updated_by, created_at, updated_at)
         select 'bt' || printf('%030d', i), ?1, ?2, i,
           json_extract(?5, '$[' || (i % 8) || ']') || ' task ' || i,
           'Notes about ' || json_extract(?5, '$[' || ((i * 3) % 8) || ']') || ' and more text',
           ?3, 'todo', 'd' || printf('%04d', i % 10000),
           case i % 5 when 0 then 'high' when 1 then 'low' else 'none' end, ?4, ?4, i, i
         from k`,
      )
        .bind(t.workspaceId, project.id, todo, t.member.id, words)
        .run();
      await env.DB.prepare(
        `with recursive k(i) as (select 1 union all select i + 1 from k where i < ${COMMENTS})
         insert into comment (id, workspace_id, project_id, task_id, author_id, body, created_at)
         select 'bc' || printf('%030d', i), ?1, ?2, 'bt' || printf('%030d', (i % ${TASKS}) + 1), ?3,
           'Comment on ' || json_extract(?4, '$[' || ((i * 5) % 8) || ']') || ' number ' || i, i
         from k`,
      )
        .bind(t.workspaceId, project.id, t.member.id, words)
        .run();

      const time = async (label: string, run: () => Promise<{ total: number }>) => {
        await run(); // warm
        const started = performance.now();
        const page = await run();
        const ms = performance.now() - started;
        console.log(JSON.stringify({ label, ms: Math.round(ms), total: page.total }));
        return { ms, total: page.total };
      };
      const base = {
        actorId: t.member.id,
        cursor: undefined,
        timeZone: "UTC",
        now: Date.now(),
      };
      const inProject = {
        ...base,
        where: { kind: "project" as const, workspaceId: t.workspaceId, key: project.key },
      };
      const cases = [
        { label: "words", q: "laptop", comments: false },
        { label: "prefix", q: "inv", comments: false },
        { label: "words+comments", q: "vendor", comments: true },
        { label: "filters only", q: "priority:high is:open", comments: false },
        { label: "combined", q: "design priority:high", comments: false },
      ];
      for (const c of cases) {
        const { ms, total } = await time(c.label, () =>
          searchTasks(env.DB, { ...inProject, q: c.q, comments: c.comments }),
        );
        expect(total, c.label).toBeGreaterThan(0);
        expect(ms, c.label).toBeLessThan(PROJECT_LIMIT_MS);
      }
      const global = await time("global", () =>
        searchTasks(env.DB, {
          ...base,
          where: { kind: "member", userId: t.member.id },
          q: "review",
          comments: false,
        }),
      );
      expect(global.ms).toBeLessThan(GLOBAL_LIMIT_MS);
    },
    SEED_TIMEOUT_MS,
  );
});
