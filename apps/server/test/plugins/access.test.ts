/**
 * Feature 011 T008 (FR-011–FR-013, SC-003; research R4–R6): plugin tokens reach only the
 * operations their scopes open, only in their own workspace; expired, tampered, stale and
 * uninstalled tokens are refused; budgets and the rate limit hold; changes say "via plugin".
 */
import { env } from "cloudflare:workers";
import { PLUGIN_TOKEN_TTL_MS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { buildOpenApiDocument } from "../../src/openapi/document";
import { PLUGIN_ROUTE_SCOPES } from "../../src/plugins/scopes";
import { auth, call, callWith, json, req } from "../support/fixtures";
import {
  asPlugin,
  grantAllScopes,
  installationPath,
  installSample,
  tokenFor,
} from "../support/plugins";
import { changeEvents, createProject, createTask, team } from "../support/projects";
import { countingD1 } from "../support/query-budget";

async function ourRoutes(): Promise<string[]> {
  const doc = (await buildOpenApiDocument(app, await auth())) as {
    paths: Record<string, Record<string, unknown>>;
  };
  return Object.entries(doc.paths)
    .filter(([path]) => !path.startsWith("/api/auth/"))
    .flatMap(([path, item]) => Object.keys(item).map((m) => `${m.toUpperCase()} ${path}`));
}

describe("plugin tokens (T008)", () => {
  it("classifies every API route for plugins (deny by default)", async () => {
    const routes = await ourRoutes();
    const unclassified = routes.filter((r) => !(r in PLUGIN_ROUTE_SCOPES));
    expect(unclassified, "classify these routes in src/plugins/scopes.ts").toEqual([]);
    const stale = Object.keys(PLUGIN_ROUTE_SCOPES).filter((r) => !routes.includes(r));
    expect(stale, "routes in src/plugins/scopes.ts that no longer exist").toEqual([]);
  });

  it("never lets a token with every scope succeed on a route closed to plugins", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Closed" });
    const installation = await installSample(t);
    await grantAllScopes(installation.id);
    const token = await tokenFor(installation.id);
    let checked = 0;
    for (const route of await ourRoutes()) {
      if (PLUGIN_ROUTE_SCOPES[route] !== null) continue;
      const [method, template] = route.split(" ") as [string, string];
      const path = template
        .replace("{id}", t.workspaceId)
        .replace("{key}", project.key)
        .replace("{ref}", task.ref)
        .replace("{pluginId}", "sample")
        .replace(/\{\w+\}/g, "x");
      const body = method === "GET" ? undefined : {};
      const res = await call(asPlugin(token, path, { method, body }));
      // Public routes answer anyone; a token must never get more than no credentials at all.
      if (res.status < 300) {
        const anonymous = await call(req(path, { method, body, origin: null }));
        expect(anonymous.status, route).toBe(res.status);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });

  it("opens in-scope operations in its own workspace and refuses the rest", async () => {
    const t = await team();
    const other = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Readable" });
    const { project: otherProject } = await createProject(other);
    const otherTask = await createTask(other, otherProject.key, { title: "Elsewhere" });
    const installation = await installSample(t);
    expect(installation.scopes).toContain("tasks:read");
    const token = await tokenFor(installation.id);
    const read = await call(asPlugin(token, `/api/workspaces/${t.workspaceId}/tasks/${task.ref}`));
    expect(read.status).toBe(200);
    // Out of scope: the sample plugin can't comment.
    const write = await call(
      asPlugin(token, `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
        method: "POST",
        body: { body: "Hi" },
      }),
    );
    expect(write.status).toBe(403);
    expect((await json<{ message: string }>(write)).message).toBe(
      "This plugin isn't allowed to do that.",
    );
    // Another workspace, even one where the same plugin is installed.
    await installSample(other);
    const elsewhere = await call(
      asPlugin(token, `/api/workspaces/${other.workspaceId}/tasks/${otherTask.ref}`),
    );
    expect(elsewhere.status).toBe(404);
    // Person-only routes stay closed even when signed-in-only.
    expect((await call(asPlugin(token, "/api/me"))).status).toBe(403);
  });

  it("refuses expired, tampered, foreign and uninstalled tokens", async () => {
    const t = await team();
    const installation = await installSample(t);
    const path = "/api/plugin/storage";
    const expired = await tokenFor(installation.id, { now: Date.now() - PLUGIN_TOKEN_TTL_MS - 1 });
    expect((await call(asPlugin(expired, path))).status).toBe(401);
    const good = await tokenFor(installation.id);
    const tampered = `${good.slice(0, -2)}${good.endsWith("AA") ? "BB" : "AA"}`;
    expect((await call(asPlugin(tampered, path))).status).toBe(401);
    const otherPlugin = await tokenFor(installation.id, { pluginId: "other" });
    expect((await call(asPlugin(otherPlugin, path))).status).toBe(401);
    expect((await call(asPlugin("ppm_pl.garbage", path))).status).toBe(401);
    expect((await call(asPlugin(good, path))).status).toBe(200);
    await call(
      req(installationPath(t.workspaceId, installation.id), {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect((await call(asPlugin(good, path))).status).toBe(401);
  });

  it("attributes changes to the plugin's member, via plugin (FR-013)", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Before" });
    const installation = await installSample(t);
    await grantAllScopes(installation.id);
    const res = await call(
      asPlugin(
        await tokenFor(installation.id),
        `/api/workspaces/${t.workspaceId}/tasks/${task.ref}`,
        {
          method: "PATCH",
          body: { title: "After" },
        },
      ),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const last = (await changeEvents(task.id)).at(-1);
    expect(last).toMatchObject({ actor_id: installation.robot.userId, via: "plugin" });
  });

  it("is read-only in an archived workspace", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Frozen" });
    const installation = await installSample(t);
    await grantAllScopes(installation.id);
    await env.DB.prepare("update organization set archivedAt = ? where id = ?")
      .bind(Date.now(), t.workspaceId)
      .run();
    const token = await tokenFor(installation.id);
    const taskPath = `/api/workspaces/${t.workspaceId}/tasks/${task.ref}`;
    expect((await call(asPlugin(token, taskPath))).status).toBe(200);
    const patch = await call(asPlugin(token, taskPath, { method: "PATCH", body: { title: "No" } }));
    expect(patch.status).toBe(409);
    const put = await call(
      asPlugin(token, "/api/plugin/storage/k", { method: "PUT", body: { value: "v" } }),
    );
    expect(put.status).toBe(409);
  });

  it("holds a plugin request to its query budget (QUERY_BUDGET_EXCEEDED)", async () => {
    const t = await team();
    const installation = await installSample(t);
    const token = await tokenFor(installation.id);
    // The entry point wraps D1 per request (research R6); a budget of 1 is spent by the token check.
    const { default: worker } = await import("../../src/index");
    const res = await worker.fetch(
      asPlugin(token, "/api/plugin/storage/k"),
      { ...env, DB: countingD1(env.DB, 1).db } as never,
      { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as never,
    );
    expect(res.status).toBe(429);
    expect((await json<{ code: string }>(res)).code).toBe("QUERY_BUDGET_EXCEEDED");
    // Through the real entry with the plugin's own budget, a storage read fits.
    expect((await call(asPlugin(token, "/api/plugin/storage/k"))).status).toBe(404);
  });

  it("rate limits per installation with the plugin's wording", async () => {
    const t = await team();
    const installation = await installSample(t);
    const token = await tokenFor(installation.id);
    let limited: Response | null = null;
    const counter = countingD1(env.DB);
    for (let i = 0; i < 200 && !limited; i++) {
      const res = await callWith(asPlugin(token, "/api/plugin/storage"), { DB: counter.db });
      if (res.status === 429) limited = res;
    }
    expect(limited, "rate limit reached").not.toBeNull();
    expect((await json<{ message: string }>(limited as Response)).message).toBe(
      "Too many requests from this plugin. Try again in a minute.",
    );
    // Another installation, and people, are unaffected.
    const other = await team();
    const otherInstallation = await installSample(other);
    expect(
      (await call(asPlugin(await tokenFor(otherInstallation.id), "/api/plugin/storage"))).status,
    ).toBe(200);
    expect((await call(req("/api/me", { cookie: t.admin.cookie }))).status).toBe(200);
  });
  it("reads comment text only with comments:read, even through search and activity", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Quiet" });
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: "zebracorn secret" },
      }),
    );
    const installation = await installSample(t);
    await env.DB.prepare("update plugin_installation set scopes = ? where id = ?")
      .bind(JSON.stringify(["tasks:read", "projects:read"]), installation.id)
      .run();
    const token = await tokenFor(installation.id);
    const search = await call(
      asPlugin(
        token,
        `/api/search?${new URLSearchParams({ q: "zebracorn", comments: "1", workspace: t.workspaceId })}`,
      ),
    );
    expect(search.status).toBe(200);
    expect((await json<{ items: unknown[] }>(search)).items).toEqual([]);
    const activity = await call(
      asPlugin(token, `/api/workspaces/${t.workspaceId}/projects/${project.key}/activity`),
    );
    expect(activity.status).toBe(403);
  });
});
