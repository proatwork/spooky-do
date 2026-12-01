/**
 * Feature 008 User Story 4 (FR-017, research R8): what task references point to, for their chips.
 * Only visible live tasks come back; everything else stays plain text.
 */
import { env } from "cloudflare:workers";
import { MAX_TASK_REFS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Ref {
  ref: string;
  title: string;
  status: { name: string; category: string };
}

const lookup = (t: Team, refs: string, as: TestUser = t.viewer) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/task-refs?refs=${encodeURIComponent(refs)}`, {
      cookie: as.cookie,
    }),
  );

const found = async (t: Team, refs: string, as?: TestUser) =>
  (await json<{ refs: Ref[] }>(await lookup(t, refs, as))).refs;

describe("task references (US4 scenarios 1–2)", () => {
  it("returns the number, title and status of visible tasks only", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const sso = await createTask(t, project.key, { title: "Set up SSO" });
    const refs = await found(t, `${sso.ref},${project.key}-999,${sso.ref}`);
    expect(refs).toEqual([
      { ref: sso.ref, title: "Set up SSO", status: { name: expect.any(String), category: "todo" } },
    ]);
  });

  it("leaves out archived tasks and another workspace's tasks", async () => {
    const t = await team();
    const other = await team();
    const { project } = await createProject(t);
    const { project: theirs } = await createProject(other);
    const archived = await createTask(t, project.key, { title: "Old" });
    const foreign = await createTask(other, theirs.key, { title: "Theirs" });
    expect(
      (
        await call(
          req(`/api/workspaces/${t.workspaceId}/tasks/${archived.ref}/archive`, {
            method: "POST",
            cookie: t.member.cookie,
          }),
        )
      ).status,
    ).toBe(200);
    expect(await found(t, `${archived.ref},${foreign.ref}`)).toEqual([]);
    expect((await lookup(t, foreign.ref, t.outsider)).status).toBe(404);
  });

  it("leaves out tasks of an archived project, and shows a status change on the next load", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Moving" });
    const before = (await found(t, task.ref))[0]?.status.name;
    await env.DB.prepare(
      "update task set column_id = (select id from workflow_column where id != task.column_id and template_id = (select template_id from workflow_column w where w.id = task.column_id) limit 1) where id = ?",
    )
      .bind(task.id)
      .run();
    const after = (await found(t, task.ref))[0]?.status.name;
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
    await env.DB.prepare("update project set archived_at = 1, archived_by = ? where id = ?")
      .bind(t.admin.id, project.id)
      .run();
    expect(await found(t, task.ref)).toEqual([]);
  });

  it("refuses anything that isn't a list of references, and more than the limit", async () => {
    const t = await team();
    expect((await lookup(t, "not a ref")).status).toBe(422);
    const many = Array.from({ length: MAX_TASK_REFS + 1 }, (_, i) => `ONB-${i + 1}`).join(",");
    expect((await lookup(t, many)).status).toBe(422);
  });
});

describe("query budgets (spec Performance)", () => {
  it("looks up a text's references in 3", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Budget" });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.viewer.cookie }));
    const res = await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/task-refs?refs=${task.ref}`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    expect(res.status).toBe(200);
  });
});
