/** Feature 004 query budgets for comment writes (spec "Performance and Query Budget"). */
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { type ApiComment, mention } from "../support/comments";
import { callWith, json, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

it("posts, edits and deletes a comment, mentions included, within 4 queries each", async () => {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Budget" });
  const counter = countingD1(env.DB);
  const id = t.workspaceId;
  const ref = task.ref;
  const run = (r: Request) => callWith(r, { DB: counter.db });
  // As in endpoints.test.ts: a fresh Worker's first request pays one-time setup, and budgets
  // are per warm request.
  await run(req("/api/me", { cookie: t.member.cookie }));

  const created = await expectBudget(counter, 4, () =>
    run(
      req(`/api/workspaces/${id}/tasks/${ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: `Hi ${mention(t.admin)} and ${mention(t.viewer)}` },
      }),
    ),
  );
  expect(created.status).toBe(201);
  const commentId = (await json<{ comment: ApiComment }>(created)).comment.id;

  const edited = await expectBudget(counter, 4, () =>
    run(
      req(`/api/workspaces/${id}/comments/${commentId}`, {
        method: "PATCH",
        cookie: t.member.cookie,
        body: { body: `Only ${mention(t.admin)} now` },
      }),
    ),
  );
  expect(edited.status).toBe(200);

  const deleted = await expectBudget(counter, 4, () =>
    run(
      req(`/api/workspaces/${id}/comments/${commentId}`, {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    ),
  );
  expect(deleted.status).toBe(200);
});
