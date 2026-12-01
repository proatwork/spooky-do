/** Feature 004 query budget: one page of a task's timeline (spec "Performance and Query Budget"). */
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { comment, mention } from "../support/comments";
import { callWith, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

it("reads one page of a task's timeline, people, tasks and replies included, within 5 queries (feature 008 R6)", async () => {
  const t = await team();
  const { project } = await createProject(t);
  const parent = await createTask(t, project.key, { title: "Parent" });
  const task = await createTask(t, project.key, { title: "Budget", parent: parent.ref });
  await comment(t, task.ref, `Hi ${mention(t.admin)}`);
  const counter = countingD1(env.DB);
  const id = t.workspaceId;
  const ref = task.ref;
  await callWith(req("/api/me", { cookie: t.member.cookie }), { DB: counter.db });
  const res = await expectBudget(counter, 5, () =>
    callWith(req(`/api/workspaces/${id}/tasks/${ref}/timeline`, { cookie: t.member.cookie }), {
      DB: counter.db,
    }),
  );
  expect(res.status).toBe(200);
});
