/**
 * Feature 011 US1 (FR-002–FR-005): workspace admins install, configure and uninstall plugins;
 * Members and Viewers read; secrets are encrypted and never returned; uninstalling revokes
 * access, removes the robot member and storage, and keeps history.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, callWith, json, req } from "../support/fixtures";
import {
  type ApiInstallation,
  asPlugin,
  installationPath,
  installSample,
  pluginsPath,
  SAMPLE,
  tokenFor,
} from "../support/plugins";
import { team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface ListBody {
  plugins: {
    id: string;
    name: string;
    scopes: string[];
    available: boolean;
    settings: unknown[];
  }[];
  installations: ApiInstallation[];
}

const list = (workspaceId: string, cookie: string) =>
  call(req(`/api/workspaces/${workspaceId}/plugins`, { cookie }));

describe("installing plugins (US1)", () => {
  it("lists the deployment's plugins with their permissions to everyone in the workspace", async () => {
    const t = await team();
    const res = await list(t.workspaceId, t.viewer.cookie);
    expect(res.status).toBe(200);
    const body = await json<ListBody>(res);
    const sample = body.plugins.find((p) => p.id === SAMPLE);
    expect(sample).toMatchObject({ name: "Sample", available: true });
    expect(sample?.scopes.length).toBeGreaterThan(0);
    expect(body.installations).toEqual([]);
  });

  it("lets only workspace admins install, change and uninstall", async () => {
    const t = await team();
    for (const who of [t.member, t.viewer]) {
      const install = await call(
        req(pluginsPath(t.workspaceId), {
          method: "POST",
          cookie: who.cookie,
          body: { settings: {} },
        }),
      );
      expect(install.status).toBe(403);
    }
    const installation = await installSample(t);
    for (const who of [t.member, t.viewer]) {
      const patch = await call(
        req(installationPath(t.workspaceId, installation.id), {
          method: "PATCH",
          cookie: who.cookie,
          body: {},
        }),
      );
      expect(patch.status).toBe(403);
      const del = await call(
        req(installationPath(t.workspaceId, installation.id), {
          method: "DELETE",
          cookie: who.cookie,
        }),
      );
      expect(del.status).toBe(403);
    }
    const seen = await json<ListBody>(await list(t.workspaceId, t.member.cookie));
    expect(seen.installations.map((i) => i.pluginId)).toEqual([SAMPLE]);
  });

  it("creates a robot member with the manifest's scopes, and refuses a second install", async () => {
    const t = await team();
    const installation = await installSample(t, { greeting: "Hi" });
    expect(installation.pendingScopes).toEqual([]);
    expect(installation.settings).toMatchObject({ greeting: "Hi", token: { set: false } });
    const robot = await env.DB.prepare(
      'select u.robot, u.digestFrequency, u.email, m.role from "user" u join member m on m.userId = u.id where u.id = ? and m.organizationId = ?',
    )
      .bind(installation.robot.userId, t.workspaceId)
      .first<{ robot: number; digestFrequency: string; email: string; role: string }>();
    expect(robot).toEqual({
      robot: 1,
      digestFrequency: "off",
      email: `${installation.id.toLowerCase()}@plugins.invalid`,
      role: "member",
    });
    const audit = await env.DB.prepare(
      "select action from audit_log_entry where target_id = ? and workspace_id = ?",
    )
      .bind(installation.id, t.workspaceId)
      .all<{ action: string }>();
    expect(audit.results.map((r) => r.action)).toEqual(["plugin.installed"]);
    const again = await call(
      req(pluginsPath(t.workspaceId), {
        method: "POST",
        cookie: t.admin.cookie,
        body: { settings: {} },
      }),
    );
    expect(again.status).toBe(409);
    expect((await json<{ code: string }>(again)).code).toBe("ALREADY_INSTALLED");
  });

  it("validates settings against the manifest and never returns secrets", async () => {
    const t = await team();
    const unknown = await call(
      req(pluginsPath(t.workspaceId), {
        method: "POST",
        cookie: t.admin.cookie,
        body: { settings: { nope: "x" } },
      }),
    );
    expect(unknown.status).toBe(422);
    const wrongType = await call(
      req(pluginsPath(t.workspaceId), {
        method: "POST",
        cookie: t.admin.cookie,
        body: { settings: { greeting: true } },
      }),
    );
    expect(wrongType.status).toBe(422);
    const installation = await installSample(t, { token: "s3cret-value" });
    expect(installation.settings.token).toEqual({ set: true });
    const stored = await env.DB.prepare("select settings from plugin_installation where id = ?")
      .bind(installation.id)
      .first<{ settings: string }>();
    expect(stored?.settings).not.toContain("s3cret-value");
    expect(JSON.parse(stored?.settings ?? "{}").token).toMatch(/^\$ba\$/);
    // Leaving a secret out keeps it; changing another field is audited by key only.
    const patched = await call(
      req(installationPath(t.workspaceId, installation.id), {
        method: "PATCH",
        cookie: t.admin.cookie,
        body: { settings: { greeting: "Hello" } },
      }),
    );
    expect(patched.status).toBe(200);
    const after = (await json<{ installation: ApiInstallation }>(patched)).installation;
    expect(after.settings).toMatchObject({ greeting: "Hello", token: { set: true } });
    const audit = await env.DB.prepare(
      "select details from audit_log_entry where target_id = ? and action = 'plugin.settings_changed'",
    )
      .bind(installation.id)
      .first<{ details: string }>();
    expect(JSON.parse(audit?.details ?? "{}")).toEqual({ keys: ["greeting"] });
    // null clears an optional field.
    const cleared = await call(
      req(installationPath(t.workspaceId, installation.id), {
        method: "PATCH",
        cookie: t.admin.cookie,
        body: { settings: { token: null } },
      }),
    );
    expect(
      (await json<{ installation: ApiInstallation }>(cleared)).installation.settings.token,
    ).toEqual({
      set: false,
    });
  });

  it("keeps old scopes until an admin approves a newer manifest's (FR-005)", async () => {
    const t = await team();
    const installation = await installSample(t);
    const [first, ...rest] = installation.scopes;
    // As if the installed version asked for fewer scopes than the current manifest.
    await env.DB.prepare("update plugin_installation set scopes = ? where id = ?")
      .bind(JSON.stringify([first]), installation.id)
      .run();
    const listed = await json<ListBody>(await list(t.workspaceId, t.admin.cookie));
    expect(listed.installations[0]?.pendingScopes).toEqual(rest);
    const oldToken = await tokenFor(installation.id);
    const approved = await call(
      req(installationPath(t.workspaceId, installation.id), {
        method: "PATCH",
        cookie: t.admin.cookie,
        body: { approveScopes: true },
      }),
    );
    const body = (await json<{ installation: ApiInstallation }>(approved)).installation;
    expect(body.scopes).toEqual(installation.scopes);
    expect(body.pendingScopes).toEqual([]);
    // Tokens minted before the approval stop working (research R4).
    const stale = await call(asPlugin(oldToken, "/api/plugin/storage"));
    expect(stale.status).toBe(401);
    const fresh = await call(
      asPlugin(await tokenFor(installation.id, { scopesVersion: 2 }), "/api/plugin/storage"),
    );
    expect(fresh.status).toBe(200);
  });

  it("uninstalls: access stops at once, member and storage go, history stays", async () => {
    const t = await team();
    const installation = await installSample(t);
    const token = await tokenFor(installation.id);
    const put = await call(
      asPlugin(token, "/api/plugin/storage/cursor", { method: "PUT", body: { value: "1" } }),
    );
    expect(put.status).toBe(200);
    const del = await call(
      req(installationPath(t.workspaceId, installation.id), {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect(del.status).toBe(204);
    expect((await call(asPlugin(token, "/api/plugin/storage/cursor"))).status).toBe(401);
    const counts = await env.DB.prepare(
      `select
        (select count(*) from member where userId = ?1) as members,
        (select count(*) from plugin_storage where installation_id = ?2) as keys,
        (select count(*) from "user" where id = ?1) as users,
        (select count(*) from audit_log_entry where target_id = ?2 and action = 'plugin.uninstalled') as audits`,
    )
      .bind(installation.robot.userId, installation.id)
      .first();
    expect(counts).toEqual({ members: 0, keys: 0, users: 1, audits: 1 });
    expect((await json<ListBody>(await list(t.workspaceId, t.admin.cookie))).installations).toEqual(
      [],
    );
    // It can be installed again, as a new installation with a new robot.
    const again = await installSample(t);
    expect(again.id).not.toBe(installation.id);
  });

  it("refuses to change or remove a plugin's member from Members", async () => {
    const t = await team();
    const installation = await installSample(t);
    const path = `/api/workspaces/${t.workspaceId}/members/${installation.robot.userId}`;
    const role = await call(
      req(path, { method: "PATCH", cookie: t.admin.cookie, body: { role: "admin" } }),
    );
    expect(role.status).toBe(403);
    expect((await json<{ message: string }>(role)).message).toContain("Plugins");
    const remove = await call(req(path, { method: "DELETE", cookie: t.admin.cookie }));
    expect(remove.status).toBe(403);
    const members = await json<{ userId: string; robot: boolean }[]>(
      await call(req(`/api/workspaces/${t.workspaceId}/members`, { cookie: t.member.cookie })),
    );
    expect(members.find((m) => m.userId === installation.robot.userId)?.robot).toBe(true);
    expect(members.filter((m) => m.robot)).toHaveLength(1);
  });

  it("stays within its budgets (list 3; install, settings, uninstall 4)", async () => {
    const t = await team();
    const counter = countingD1(env.DB);
    const via = (r: Request) => callWith(r, { DB: counter.db });
    // Warm better-auth's per-isolate configuration, as the other budget tests do.
    await via(req("/api/me", { cookie: t.admin.cookie }));
    await expectBudget(counter, 4, () =>
      via(
        req(`/api/workspaces/${t.workspaceId}/plugins/sample`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { settings: {} },
        }),
      ),
    );
    await expectBudget(counter, 3, () =>
      via(req(`/api/workspaces/${t.workspaceId}/plugins`, { cookie: t.admin.cookie })),
    );
    await expectBudget(counter, 4, () =>
      via(
        req(`/api/workspaces/${t.workspaceId}/plugins/sample`, {
          method: "PATCH",
          cookie: t.admin.cookie,
          body: { settings: { greeting: "x" }, approveScopes: true },
        }),
      ),
    );
    await expectBudget(counter, 4, () =>
      via(
        req(`/api/workspaces/${t.workspaceId}/plugins/sample`, {
          method: "DELETE",
          cookie: t.admin.cookie,
        }),
      ),
    );
  });
});
