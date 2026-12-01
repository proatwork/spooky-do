/**
 * SC-007: every admin action appears in the audit log, exactly once per action, and together
 * the admin endpoints cover every action in the closed list (data-model.md
 * `audit_log_entry.action`).
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runBackupStep } from "../../src/jobs/backups";
import { AUDIT_ACTIONS } from "../../src/repositories/audit";
import { getDb } from "../../src/repositories/db";
import { fakeProvider } from "../support/email";
import { FakeS3 } from "../support/fake-s3";
import { call, callWith, createUser, json, ORIGIN, req, signedInUser } from "../support/fixtures";
import { mockTokenEndpoint } from "../support/oauth";

afterEach(() => vi.restoreAllMocks());

async function auditCount() {
  const r = await getDb(env.DB)
    .k.selectFrom("audit_log_entry")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

async function lastActions(n: number) {
  const rows = await getDb(env.DB)
    .k.selectFrom("audit_log_entry")
    .select("action")
    .orderBy("at", "desc")
    .orderBy("id", "desc")
    .limit(n)
    .execute();
  return rows.map((r) => r.action);
}

describe("audit completeness (SC-007)", () => {
  it("records exactly one entry per admin action, covering every action in the list", async () => {
    const seen = new Set<string>();
    async function expectOne(action: string, run: () => Promise<Response>) {
      const before = await auditCount();
      const res = await run();
      expect(res.status, `${action}: ${await res.clone().text()}`).toBeLessThan(400);
      expect(await auditCount(), action).toBe(before + 1);
      expect(await lastActions(1), action).toEqual([action]);
      seen.add(action);
      return res;
    }

    // deployment.claimed
    await expectOne("deployment.claimed", () =>
      call(
        req("/api/setup/claim", {
          method: "POST",
          body: {
            code: "test-code-123",
            name: "Root",
            email: "root@acme.com",
            password: "correct horse battery",
          },
        }),
      ),
    );
    const { signIn } = await import("../support/fixtures");
    const root = { cookie: await signIn("root@acme.com") };
    const da = await signedInUser({ role: "deployment_admin" });
    const target = await signedInUser();

    const created = await expectOne("workspace.created", () =>
      call(
        req("/api/workspaces", { method: "POST", cookie: root.cookie, body: { name: "Audit Co" } }),
      ),
    );
    const w = (await json<{ workspace: { id: string } }>(created)).workspace.id;
    await expectOne("workspace.renamed", () =>
      call(
        req(`/api/workspaces/${w}`, {
          method: "PATCH",
          cookie: da.cookie,
          body: { name: "Audit Co 2" },
        }),
      ),
    );
    await expectOne("workspace.auto_join_changed", () =>
      call(
        req(`/api/workspaces/${w}`, {
          method: "PATCH",
          cookie: da.cookie,
          body: { autoJoinEnabled: true },
        }),
      ),
    );
    await expectOne("member.added", () =>
      call(
        req(`/api/workspaces/${w}/members`, {
          method: "POST",
          cookie: da.cookie,
          body: { userId: target.id, role: "member" },
        }),
      ),
    );
    await expectOne("member.role_changed", () =>
      call(
        req(`/api/workspaces/${w}/members/${target.id}`, {
          method: "PATCH",
          cookie: da.cookie,
          body: { role: "viewer" },
        }),
      ),
    );
    await expectOne("member.removed", () =>
      call(
        req(`/api/workspaces/${w}/members/${target.id}`, { method: "DELETE", cookie: da.cookie }),
      ),
    );
    const inv = await expectOne("invitation.created", () =>
      call(
        req(`/api/workspaces/${w}/invitations`, {
          method: "POST",
          cookie: da.cookie,
          body: { email: "new@acme.com", role: "member" },
        }),
      ),
    );
    const invId = (await json<{ invitation: { id: string } }>(inv)).invitation.id;
    const resent = await expectOne("invitation.resent", () =>
      call(
        req(`/api/invitations/${invId}/resend`, { method: "POST", cookie: da.cookie, body: {} }),
      ),
    );
    const resentId = (await json<{ invitation: { id: string } }>(resent)).invitation.id;
    await expectOne("invitation.revoked", () =>
      call(req(`/api/invitations/${resentId}`, { method: "DELETE", cookie: da.cookie })),
    );
    const inv2 = await json<{ invitation: { id: string } }>(
      await call(
        req(`/api/workspaces/${w}/invitations`, {
          method: "POST",
          cookie: da.cookie,
          body: { email: "joiner@acme.com", role: "member" },
        }),
      ),
    );
    // Accepting writes two entries (invitation.accepted + member.added), by design.
    const before = await auditCount();
    await call(
      req(`/api/invitations/${inv2.invitation.id}/accept`, {
        method: "POST",
        body: { name: "Joiner", password: "correct horse battery" },
      }),
    );
    expect(await auditCount()).toBe(before + 2);
    expect((await lastActions(2)).sort()).toEqual(["invitation.accepted", "member.added"]);
    seen.add("invitation.accepted");

    await expectOne("workspace.archived", () =>
      call(req(`/api/workspaces/${w}/archive`, { method: "POST", cookie: da.cookie, body: {} })),
    );
    await expectOne("workspace.restored", () =>
      call(req(`/api/workspaces/${w}/restore`, { method: "POST", cookie: da.cookie, body: {} })),
    );

    const victim = await createUser();
    await expectOne("user.deactivated", () =>
      call(
        req(`/api/admin/users/${victim.id}/deactivate`, {
          method: "POST",
          cookie: da.cookie,
          body: {},
        }),
      ),
    );
    await expectOne("user.reactivated", () =>
      call(
        req(`/api/admin/users/${victim.id}/reactivate`, {
          method: "POST",
          cookie: da.cookie,
          body: {},
        }),
      ),
    );
    await expectOne("user.sessions_ended", () =>
      call(
        req(`/api/admin/users/${victim.id}/sessions/revoke`, {
          method: "POST",
          cookie: da.cookie,
          body: {},
        }),
      ),
    );
    await expectOne("user.password_reset_by_admin", () =>
      call(
        req(`/api/admin/users/${victim.id}/password`, {
          method: "POST",
          cookie: da.cookie,
          body: { temporaryPassword: "temporary password 1" },
        }),
      ),
    );
    await expectOne("deployment_admin.granted", () =>
      call(req(`/api/admin/deployment-admins/${victim.id}`, { method: "PUT", cookie: da.cookie })),
    );
    await expectOne("deployment_admin.revoked", () =>
      call(
        req(`/api/admin/deployment-admins/${victim.id}`, { method: "DELETE", cookie: da.cookie }),
      ),
    );

    await expectOne("provider.credentials_changed", () =>
      call(
        req("/api/admin/providers/google", {
          method: "PUT",
          cookie: da.cookie,
          body: { clientId: "gid", clientSecret: "gsecret" },
        }),
      ),
    );
    const test = await json<{ authorizeUrl: string }>(
      await call(
        req("/api/admin/providers/google/test", { method: "POST", cookie: da.cookie, body: {} }),
      ),
    );
    mockTokenEndpoint("google", {
      sub: "g",
      email: "root@acme.com",
      email_verified: true,
      name: "Root",
    });
    const state = new URL(test.authorizeUrl).searchParams.get("state") as string;
    await expectOne("provider.tested", () =>
      call(req(`/api/auth/callback/google?code=c&state=${state}`, { origin: null })),
    );
    await expectOne("provider.enabled", () =>
      call(
        req("/api/admin/providers/google/enable", { method: "POST", cookie: da.cookie, body: {} }),
      ),
    );
    await expectOne("provider.disabled", () =>
      call(
        req("/api/admin/providers/google/disable", { method: "POST", cookie: da.cookie, body: {} }),
      ),
    );

    // Feature 009: deleting a label (creating and using one isn't an admin action).
    const createdLabel = await call(
      req(`/api/workspaces/${w}/labels`, {
        method: "POST",
        cookie: da.cookie,
        body: { name: "Audit" },
      }),
    );
    const labelId = (await json<{ label: { id: string } }>(createdLabel)).label.id;
    await expectOne("label.deleted", () =>
      call(req(`/api/workspaces/${w}/labels/${labelId}`, { method: "DELETE", cookie: da.cookie })),
    );

    // Feature 014: a project's public link turned on, replaced and turned off.
    await call(
      req(`/api/workspaces/${w}/projects`, {
        method: "POST",
        cookie: da.cookie,
        body: { name: "Shared", key: "SHR" },
      }),
    );
    const linkPath = `/api/workspaces/${w}/projects/SHR/public-link`;
    await expectOne("project.public_link_enabled", () =>
      call(req(linkPath, { method: "PUT", cookie: da.cookie })),
    );
    await expectOne("project.public_link_replaced", () =>
      call(req(`${linkPath}/replace`, { method: "POST", cookie: da.cookie })),
    );
    await expectOne("project.public_link_disabled", () =>
      call(req(linkPath, { method: "DELETE", cookie: da.cookie })),
    );

    // Feature 015: starting a backup and downloading it.
    await env.DB.prepare("delete from backup").run();
    const quietQueue = { send: async () => {} };
    const quietEnv = { ...env, BACKUP_QUEUE: quietQueue } as unknown as Env;
    const startedBackup = await expectOne("backup.started", () =>
      callWith(req("/api/admin/backups", { method: "POST", cookie: da.cookie }), {
        BACKUP_QUEUE: quietQueue,
      }),
    );
    const backupId = (await json<{ backup: { id: string } }>(startedBackup)).backup.id;
    while ((await runBackupStep(quietEnv, backupId)) === "next") {}
    await expectOne("backup.downloaded", () =>
      callWith(req(`/api/admin/backups/${backupId}/download`, { cookie: da.cookie }), {
        BACKUP_QUEUE: quietQueue,
      }),
    );

    // Feature 008: Admin -> Files, the location (to a fake bucket) and the limits.
    const s3 = new FakeS3("https://s3.example.com", "files", { allowedOrigin: ORIGIN });
    vi.stubGlobal("fetch", s3.fetch);
    await expectOne("storage.location_changed", () =>
      call(
        req("/api/admin/storage", {
          method: "PUT",
          cookie: da.cookie,
          body: {
            location: {
              kind: "s3",
              endpoint: "https://s3.example.com",
              region: "auto",
              bucket: "files",
              accessKeyId: "AK",
              secretAccessKey: "SK",
            },
            maxFileBytes: 25_000_000,
            workspaceQuotaBytes: 5_000_000_000,
          },
        }),
      ),
    );
    vi.unstubAllGlobals();
    await expectOne("storage.limits_changed", () =>
      call(
        req("/api/admin/storage", {
          method: "PUT",
          cookie: da.cookie,
          body: { maxFileBytes: 20_000_000, workspaceQuotaBytes: 5_000_000_000 },
        }),
      ),
    );
    await env.DB.prepare(
      "update deployment_settings set storage_location_id = null, max_file_bytes = 25000000",
    ).run();

    // Feature 009: a workspace template's life, and the workspace's workflow settings.
    const tpl = await expectOne("template.created", () =>
      call(
        req(`/api/workspaces/${w}/templates`, {
          method: "POST",
          cookie: da.cookie,
          body: { name: "Audit flow", fromTemplateId: "wft_starter" },
        }),
      ),
    );
    let flow = (
      await json<{ template: { id: string; version: number; columns: { id: string }[] } }>(tpl)
    ).template;
    const flowPath = `/api/workspaces/${w}/templates/${flow.id}`;
    const step = async (action: string, method: string, path: string, body: object) => {
      const res = await expectOne(action, () =>
        call(req(path, { method, cookie: da.cookie, body: { ...body, version: flow.version } })),
      );
      flow = (await json<{ template: typeof flow }>(res)).template;
    };
    await step("template.updated", "PATCH", flowPath, { name: "Audit flow 2" });
    await step("template.column_added", "POST", `${flowPath}/columns`, {
      name: "Review",
      category: "in_progress",
    });
    const added = flow.columns.at(-1)?.id as string;
    await step("template.column_updated", "PATCH", `${flowPath}/columns/${added}`, { name: "QA" });
    await step("template.column_removed", "DELETE", `${flowPath}/columns/${added}`, {});
    await expectOne("workflow.settings_changed", () =>
      call(
        req(`/api/workspaces/${w}/workflow-settings`, {
          method: "PUT",
          cookie: da.cookie,
          body: { allowDetach: false },
        }),
      ),
    );
    await expectOne("template.deleted", () =>
      call(req(flowPath, { method: "DELETE", cookie: da.cookie })),
    );

    // Feature 011: a plugin's life in a workspace.
    const pluginPath = `/api/workspaces/${w}/plugins/sample`;
    const installed = await expectOne("plugin.installed", () =>
      call(req(pluginPath, { method: "POST", cookie: da.cookie, body: { settings: {} } })),
    );
    const installationId = (await json<{ installation: { id: string } }>(installed)).installation
      .id;
    const installationPath = `/api/workspaces/${w}/installations/${installationId}`;
    await expectOne("plugin.settings_changed", () =>
      call(
        req(installationPath, {
          method: "PATCH",
          cookie: da.cookie,
          body: { settings: { greeting: "Hi" } },
        }),
      ),
    );
    // As if the installed version asked for less than the current manifest.
    await env.DB.prepare("update plugin_installation set scopes = '[]' where id = ?")
      .bind(installationId)
      .run();
    await expectOne("plugin.scopes_approved", () =>
      call(
        req(installationPath, {
          method: "PATCH",
          cookie: da.cookie,
          body: { approveScopes: true },
        }),
      ),
    );
    await env.DB.batch([
      env.DB.prepare(
        `insert into change_event (id, workspace_id, subject_type, subject_id, action, actor_id, via,
          changes, sequence, created_at, delivered_at)
         values ('ce-audit', ?, 'task', 'audit-task', 'task.moved', ?, 'app', '{}', 1, 0, 0)`,
      ).bind(w, da.id),
      env.DB.prepare(
        `insert into plugin_delivery (id, installation_id, change_event_id, event, event_version,
          idempotency_key, subject_id, sequence, payload, status, attempts, next_attempt_at,
          created_at, updated_at)
         values ('pd-audit', ?, 'ce-audit', 'task.completed', 1, 'ce-audit:task.completed',
          'audit-task', 1, '{}', 'failed', 5, 0, 0, 0)`,
      ).bind(installationId),
    ]);
    await expectOne("plugin.replayed", () =>
      call(
        req(`${installationPath}/deliveries/pd-audit/redeliver`, {
          method: "POST",
          cookie: da.cookie,
        }),
      ),
    );
    // Feature 012: turning off and on, and a regenerated secret (a webhook has one).
    await expectOne("plugin.disabled", () =>
      call(req(`${installationPath}/disable`, { method: "POST", cookie: da.cookie })),
    );
    await expectOne("plugin.enabled", () =>
      call(req(`${installationPath}/enable`, { method: "POST", cookie: da.cookie })),
    );
    await expectOne("plugin.uninstalled", () =>
      call(req(installationPath, { method: "DELETE", cookie: da.cookie })),
    );
    const webhook = await call(
      req(`/api/workspaces/${w}/plugins/webhooks`, {
        method: "POST",
        cookie: da.cookie,
        body: { name: "Audit", settings: { url: "https://hooks.example.com/audit" } },
      }),
    );
    const webhookId = (await json<{ installation: { id: string } }>(webhook)).installation.id;
    await expectOne("plugin.secret_regenerated", () =>
      call(
        req(`/api/workspaces/${w}/installations/${webhookId}/settings/secret/regenerate`, {
          method: "POST",
          cookie: da.cookie,
        }),
      ),
    );

    // Feature 007: email setup, test, on and off.
    fakeProvider();
    await expectOne("email.setup_changed", () =>
      call(
        req("/api/admin/email", {
          method: "PUT",
          cookie: da.cookie,
          body: {
            provider: "resend",
            apiKey: "re_key",
            fromName: "PPM",
            fromAddress: "digest@acme.com",
            appUrl: "https://pm.acme.com",
          },
        }),
      ),
    );
    await expectOne("email.tested", () =>
      call(req("/api/admin/email/test", { method: "POST", cookie: da.cookie, body: {} })),
    );
    await expectOne("email.enabled", () =>
      call(req("/api/admin/email/enable", { method: "POST", cookie: da.cookie, body: {} })),
    );
    await expectOne("email.disabled", () =>
      call(req("/api/admin/email/disable", { method: "POST", cookie: da.cookie, body: {} })),
    );

    // Changing domains and the switch in one save writes both entries.
    const b2 = await auditCount();
    await call(
      req("/api/admin/settings/domains", {
        method: "PUT",
        cookie: da.cookie,
        body: { companyDomains: ["acme.com"], requireCompanyDomains: true, confirm: true },
      }),
    );
    expect(await auditCount()).toBe(b2 + 2);
    seen.add("settings.domains_changed");
    seen.add("settings.enforcement_changed");

    expect([...seen].sort()).toEqual([...AUDIT_ACTIONS].sort());
  });
});
