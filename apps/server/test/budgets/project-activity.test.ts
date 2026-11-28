/** Feature 004 query budget: one page of a project's activity (spec "Performance and Query Budget"). */
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { comment, mention } from "../support/comments";
import { callWith, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

it("reads one page of a project's activity, people and tasks included, within 4 queries", async () => {
  const t = await team();
  const { project } = await createProject(t);
  const parent = await createTask(t, project.key, { title: "Parent" });
  const task = await createTask(t, project.key, { title: "Child", parent: parent.ref });
  await comment(t, task.ref, `Hi ${mention(t.admin)}`);
  const counter = countingD1(env.DB);
  const id = t.workspaceId;
  const key = project.key;
  await callWith(req("/api/me", { cookie: t.member.cookie }), { DB: counter.db });
  const res = await expectBudget(counter, 4, () =>
    callWith(req(`/api/workspaces/${id}/projects/${key}/activity`, { cookie: t.member.cookie }), {
      DB: counter.db,
    }),
  );
  expect(res.status).toBe(200);
});
