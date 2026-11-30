/**
 * Feature 009 User Story 5: company templates and the company default (FR-009, FR-012, FR-016,
 * FR-017, FR-024; contracts "Company templates"). Deployment admins only; edits reach projects in
 * every workspace; refusals give counts, never other workspaces' project names.
 */

import { env } from "cloudflare:workers";
import { STARTER_TEMPLATE_ID } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req, signedInUser, type TestUser } from "../support/fixtures";
import { createProject, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface ApiTemplate {
  id: string;
  name: string;
  version: number;
  scope: string;
  columns: { id: string; name: string }[];
  isCompanyDefault: boolean;
  isWorkspaceDefault?: boolean;
  usage: { projects: number; workspaces?: number };
}

const send = (as: TestUser, method: string, path: string, body?: unknown) =>
  call(req(path, { method, cookie: as.cookie, body }));

async function ok<T>(res: Response, status = 200): Promise<T> {
  expect(res.status, await res.clone().text()).toBe(status);
  return json<T>(res);
}

async function companyTemplate(da: TestUser, name: string) {
  return (
    await ok<{ template: ApiTemplate }>(
      await send(da, "POST", "/api/admin/templates", { name, fromTemplateId: STARTER_TEMPLATE_ID }),
      201,
    )
  ).template;
}

describe("company templates", () => {
  it("are for deployment admins, listed with the starter as the default", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const t = await team();
    const list = await ok<{ templates: ApiTemplate[]; settings: { defaultTemplateId: string } }>(
      await send(da, "GET", "/api/admin/templates"),
    );
    const starter = list.templates.find((x) => x.id === STARTER_TEMPLATE_ID);
    expect(starter).toMatchObject({ scope: "company", isCompanyDefault: true });
    expect(starter?.usage.workspaces).toBeTypeOf("number");
    for (const res of [
      await send(t.admin, "GET", "/api/admin/templates"),
      await send(t.admin, "POST", "/api/admin/templates", {
        name: "Nope",
        fromTemplateId: STARTER_TEMPLATE_ID,
      }),
    ]) {
      expect(res.status).toBe(403);
    }
  });

  it("only copy from company templates", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const t = await team();
    const own = await ok<{ template: ApiTemplate }>(
      await send(t.admin, "POST", `/api/workspaces/${t.workspaceId}/templates`, {
        name: "Ours",
        fromTemplateId: STARTER_TEMPLATE_ID,
      }),
      201,
    );
    expect(
      (
        await send(da, "POST", "/api/admin/templates", {
          name: "Stolen",
          fromTemplateId: own.template.id,
        })
      ).status,
    ).toBe(404);
  });

  it("become the default for workspaces without their own", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const support = await companyTemplate(da, `Support ${Date.now()}`);
    await ok(
      await send(da, "PUT", "/api/admin/workflow-settings", { defaultTemplateId: support.id }),
    );
    const t = await team();
    const { project } = await createProject(t);
    const read = await ok<{ template: { id: string } }>(
      await send(t.member, "GET", `/api/workspaces/${t.workspaceId}/projects/${project.key}`),
    );
    expect(read.template.id).toBe(support.id);
    // A workspace's own default wins.
    const own = await ok<{ template: ApiTemplate }>(
      await send(t.admin, "POST", `/api/workspaces/${t.workspaceId}/templates`, {
        name: "Ours",
        fromTemplateId: support.id,
      }),
      201,
    );
    await ok(
      await send(t.admin, "PUT", `/api/workspaces/${t.workspaceId}/workflow-settings`, {
        defaultTemplateId: own.template.id,
      }),
    );
    const second = await createProject(t);
    const read2 = await ok<{ template: { id: string } }>(
      await send(
        t.member,
        "GET",
        `/api/workspaces/${t.workspaceId}/projects/${second.project.key}`,
      ),
    );
    expect(read2.template.id).toBe(own.template.id);
    // Only a company template can be the company default.
    expect(
      (
        await send(da, "PUT", "/api/admin/workflow-settings", {
          defaultTemplateId: own.template.id,
        })
      ).status,
    ).toBe(422);
    await ok(
      await send(da, "PUT", "/api/admin/workflow-settings", {
        defaultTemplateId: STARTER_TEMPLATE_ID,
      }),
    );
  });

  it("refuse deletion while used or the default, with counts only", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const shared = await companyTemplate(da, `Shared ${Date.now()}`);
    const a = await team();
    const b = await team();
    await createProject(a, a.member, { templateId: shared.id });
    await createProject(b, b.member, { templateId: shared.id });
    const res = await send(da, "DELETE", `/api/admin/templates/${shared.id}`);
    expect(res.status).toBe(409);
    const body = await json<{ code: string; details: Record<string, unknown> }>(res);
    expect(body.code).toBe("TEMPLATE_IN_USE");
    expect(body.details).toEqual({ projects: 2, workspaces: 2, isDefault: false });
    const starter = await send(da, "DELETE", `/api/admin/templates/${STARTER_TEMPLATE_ID}`);
    expect((await json<{ details: { isDefault: boolean } }>(starter)).details.isDefault).toBe(true);
  });

  it("are edited for projects in every workspace, and read-only from a workspace", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const shared = await companyTemplate(da, `Everywhere ${Date.now()}`);
    const a = await team();
    const b = await team();
    const pa = await createProject(a, a.member, { templateId: shared.id });
    const pb = await createProject(b, b.member, { templateId: shared.id });
    const edited = await ok<{ template: ApiTemplate }>(
      await send(da, "POST", `/api/admin/templates/${shared.id}/columns`, {
        name: "QA",
        category: "in_progress",
        version: shared.version,
      }),
      201,
    );
    expect(edited.template.usage).toEqual({ projects: 2, workspaces: 2 });
    for (const [t, p] of [
      [a, pa],
      [b, pb],
    ] as const) {
      const read = await ok<{ columns: { name: string }[] }>(
        await send(t.member, "GET", `/api/workspaces/${t.workspaceId}/projects/${p.project.key}`),
      );
      expect(read.columns.map((c) => c.name)).toContain("QA");
    }
    const usage = await ok<{ workspaces: number }>(
      await send(
        da,
        "GET",
        `/api/admin/templates/${shared.id}/columns/${edited.template.columns.at(-1)?.id}/usage`,
      ),
    );
    expect(usage.workspaces).toBe(0);
    expect(
      (
        await send(a.admin, "PATCH", `/api/workspaces/${a.workspaceId}/templates/${shared.id}`, {
          name: "Mine",
          version: edited.template.version,
        })
      ).status,
    ).toBe(403);
  });

  it("stay within budget", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: da.cookie }));
    await expectBudget(counter, 3, () => run(req("/api/admin/templates", { cookie: da.cookie })));
    const created = await expectBudget(counter, 5, () =>
      run(
        req("/api/admin/templates", {
          method: "POST",
          cookie: da.cookie,
          body: { name: `Budget ${Date.now()}`, fromTemplateId: STARTER_TEMPLATE_ID },
        }),
      ),
    );
    let { template: tpl } = await json<{ template: ApiTemplate }>(created);
    await expectBudget(counter, 3, () =>
      run(req(`/api/admin/templates/${tpl.id}`, { cookie: da.cookie })),
    );
    tpl = (
      await json<{ template: ApiTemplate }>(
        await expectBudget(counter, 5, () =>
          run(
            req(`/api/admin/templates/${tpl.id}`, {
              method: "PATCH",
              cookie: da.cookie,
              body: { name: `Budgeted ${Date.now()}`, version: tpl.version },
            }),
          ),
        ),
      )
    ).template;
    tpl = (
      await json<{ template: ApiTemplate }>(
        await expectBudget(counter, 5, () =>
          run(
            req(`/api/admin/templates/${tpl.id}/columns`, {
              method: "POST",
              cookie: da.cookie,
              body: { name: "QA", category: "todo", version: tpl.version },
            }),
          ),
        ),
      )
    ).template;
    const qa = tpl.columns.at(-1)?.id as string;
    await expectBudget(counter, 3, () =>
      run(req(`/api/admin/templates/${tpl.id}/columns/${qa}/usage`, { cookie: da.cookie })),
    );
    tpl = (
      await json<{ template: ApiTemplate }>(
        await expectBudget(counter, 6, () =>
          run(
            req(`/api/admin/templates/${tpl.id}/columns/${qa}`, {
              method: "PATCH",
              cookie: da.cookie,
              body: { name: "Checks", version: tpl.version },
            }),
          ),
        ),
      )
    ).template;
    await expectBudget(counter, 6, () =>
      run(
        req(`/api/admin/templates/${tpl.id}/columns/${qa}`, {
          method: "DELETE",
          cookie: da.cookie,
          body: { version: tpl.version },
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      run(
        req("/api/admin/workflow-settings", {
          method: "PUT",
          cookie: da.cookie,
          body: { defaultTemplateId: STARTER_TEMPLATE_ID },
        }),
      ),
    );
    await expectBudget(counter, 5, () =>
      run(req(`/api/admin/templates/${tpl.id}`, { method: "DELETE", cookie: da.cookie })),
    );
  });
});
