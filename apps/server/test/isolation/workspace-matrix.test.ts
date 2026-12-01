/**
 * Constitution VI / XI: every route is classified, and no workspace-scoped route lets a member of
 * workspace A reach workspace B. Routes come from the generated OpenAPI document, so a route
 * added later fails this test until it is classified here. No database mocking.
 */
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { buildOpenApiDocument } from "../../src/openapi/document";
import { uploadRequest } from "../support/attachments";
import {
  addMember,
  auth,
  call,
  createInvitationRow,
  createWorkspace,
  req,
  signedInUser,
} from "../support/fixtures";

type Kind = "public" | "self" | "deployment_admin" | "workspace";

/** `METHOD path` → how the route is protected. */
const CLASSIFICATION: Record<string, Kind> = {
  "GET /api/health": "public",
  "GET /api/setup/status": "public",
  "POST /api/setup/claim": "public",
  "GET /api/setup/providers": "public",
  "GET /api/invitations/{id}/public": "public",
  "POST /api/invitations/{id}/accept": "public",
  "GET /api/me": "self",
  "PATCH /api/me": "self",
  "POST /api/me/password": "self",
  "POST /api/me/last-workspace": "self",
  "PUT /api/me/avatar": "self",
  "DELETE /api/me/avatar": "self",
  "GET /api/avatars/{key}": "self",
  "GET /api/workspaces": "self",
  "POST /api/workspaces": "deployment_admin",
  "GET /api/onboarding": "deployment_admin",
  "GET /api/admin/users": "deployment_admin",
  "POST /api/workspaces/{id}/archive": "deployment_admin",
  "POST /api/workspaces/{id}/restore": "deployment_admin",
  "POST /api/workspaces/{id}/members": "deployment_admin",
  "GET /api/workspaces/{id}": "workspace",
  "PATCH /api/workspaces/{id}": "workspace",
  "GET /api/workspaces/{id}/members": "workspace",
  "GET /api/workspaces/{id}/invitations": "workspace",
  "POST /api/workspaces/{id}/invitations": "workspace",
  "POST /api/invitations/{id}/resend": "workspace",
  "DELETE /api/invitations/{id}": "workspace",
  "POST /api/invitations/{id}/accept/social": "public",
  "GET /api/me/accounts": "self",
  "POST /api/me/accounts/{provider}/link": "self",
  "POST /api/admin/users/{id}/deactivate": "deployment_admin",
  "POST /api/admin/users/{id}/reactivate": "deployment_admin",
  "POST /api/admin/users/{id}/sessions/revoke": "deployment_admin",
  "POST /api/admin/users/{id}/password": "deployment_admin",
  "PUT /api/admin/deployment-admins/{userId}": "deployment_admin",
  "DELETE /api/admin/deployment-admins/{userId}": "deployment_admin",
  "GET /api/admin/settings/domains": "deployment_admin",
  "POST /api/admin/settings/domains/preview": "deployment_admin",
  "PUT /api/admin/settings/domains": "deployment_admin",
  "GET /api/admin/providers": "deployment_admin",
  "PUT /api/admin/providers/{provider}": "deployment_admin",
  "POST /api/admin/providers/{provider}/test": "deployment_admin",
  "POST /api/admin/providers/{provider}/enable": "deployment_admin",
  "POST /api/admin/providers/{provider}/disable": "deployment_admin",
  "GET /api/admin/providers/{provider}/provider-only-users": "deployment_admin",
  // A workspace admin may read their own workspace's entries; audit.test.ts covers the rules.
  "GET /api/admin/audit": "self",
  "PATCH /api/workspaces/{id}/members/{userId}": "workspace",
  "DELETE /api/workspaces/{id}/members/{userId}": "workspace",
  // Feature 003.
  "GET /api/workspaces/{id}/projects": "workspace",
  "POST /api/workspaces/{id}/projects": "workspace",
  "GET /api/workspaces/{id}/projects/{key}": "workspace",
  "POST /api/workspaces/{id}/projects/{key}/tasks": "workspace",
  "GET /api/workspaces/{id}/projects/{key}/columns/{columnId}/tasks": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/move": "workspace",
  "GET /api/workspaces/{id}/tasks/{ref}": "workspace",
  "PATCH /api/workspaces/{id}/tasks/{ref}": "workspace",
  "PUT /api/workspaces/{id}/tasks/{ref}/assignees": "workspace",
  "GET /api/workspaces/{id}/projects/{key}/tasks": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/reparent": "workspace",
  "PATCH /api/workspaces/{id}/projects/{key}": "workspace",
  "POST /api/workspaces/{id}/projects/{key}/archive": "workspace",
  "POST /api/workspaces/{id}/projects/{key}/restore": "workspace",
  "GET /api/workspaces/{id}/projects/{key}/archive": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/archive": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/restore": "workspace",
  // Feature 004.
  "GET /api/workspaces/{id}/tasks/{ref}/timeline": "workspace",
  // Feature 006: the caller's own inbox and settings; follows and My tasks are per workspace.
  "GET /api/me/notifications": "self",
  "GET /api/me/notifications/unread-count": "self",
  "POST /api/me/notifications/{id}/read": "self",
  "POST /api/me/notifications/{id}/unread": "self",
  "POST /api/me/notifications/read-all": "self",
  "GET /api/me/notification-settings": "self",
  "PUT /api/me/notification-settings": "self",
  "PUT /api/workspaces/{id}/tasks/{ref}/follow": "workspace",
  "DELETE /api/workspaces/{id}/tasks/{ref}/follow": "workspace",
  "GET /api/workspaces/{id}/my-tasks": "workspace",
  "GET /api/workspaces/{id}/projects/{key}/activity": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/comments": "workspace",
  "PATCH /api/workspaces/{id}/comments/{commentId}": "workspace",
  "DELETE /api/workspaces/{id}/comments/{commentId}": "workspace",
  "GET /api/workspaces/{id}/tasks/{ref}/attachments": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/attachments": "workspace",
  "GET /api/workspaces/{id}/attachments/{attachmentId}/content": "workspace",
  "DELETE /api/workspaces/{id}/attachments/{attachmentId}": "workspace",
  "GET /api/workspaces/{id}/task-refs": "workspace",
  "PUT /api/workspaces/{id}/comments/{commentId}/reactions/{emoji}": "workspace",
  "DELETE /api/workspaces/{id}/comments/{commentId}/reactions/{emoji}": "workspace",
  "PUT /api/workspaces/{id}/comments/{commentId}/resolved": "workspace",
  "DELETE /api/workspaces/{id}/comments/{commentId}/resolved": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/attachments/uploads": "workspace",
  "POST /api/workspaces/{id}/tasks/{ref}/attachments/links": "workspace",
  "POST /api/workspaces/{id}/attachments/{attachmentId}/complete": "workspace",
  "GET /api/admin/storage": "deployment_admin",
  "POST /api/admin/storage/test": "deployment_admin",
  "PUT /api/admin/storage": "deployment_admin",
  // Feature 007: email setup and the delivery log are deployment-admin only (FR-007).
  "GET /api/admin/email": "deployment_admin",
  "PUT /api/admin/email": "deployment_admin",
  "POST /api/admin/email/test": "deployment_admin",
  "POST /api/admin/email/enable": "deployment_admin",
  "POST /api/admin/email/disable": "deployment_admin",
  "GET /api/admin/email/deliveries": "deployment_admin",
  // The caller's own digest settings; unsubscribe links carry their own signed proof.
  "GET /api/me/digest": "self",
  // Feature 013: Connected apps and the consent page read only the person's own consents.
  "GET /api/me/mcp-clients": "self",
  "DELETE /api/me/mcp-clients/{clientId}": "self",
  "GET /api/me/oauth/consent": "self",
  "PUT /api/me/digest": "self",
  "GET /api/unsubscribe/{token}": "public",
  "POST /api/unsubscribe/{token}": "public",
  // Feature 014: a project's public link; the public reads carry their own secret token.
  "GET /api/workspaces/{id}/projects/{key}/public-link": "workspace",
  "PUT /api/workspaces/{id}/projects/{key}/public-link": "workspace",
  "DELETE /api/workspaces/{id}/projects/{key}/public-link": "workspace",
  "POST /api/workspaces/{id}/projects/{key}/public-link/replace": "workspace",
  "GET /api/share/{token}": "public",
  "GET /api/share/{token}/columns/{columnId}/tasks": "public",
  "GET /api/share/{token}/tasks/{ref}": "public",
  "GET /api/admin/backups": "deployment_admin",
  "POST /api/admin/backups": "deployment_admin",
  "GET /api/admin/backups/{backupId}/download": "deployment_admin",
  // Feature 009: labels belong to one workspace (FR-024).
  "GET /api/workspaces/{id}/labels": "workspace",
  "POST /api/workspaces/{id}/labels": "workspace",
  "PATCH /api/workspaces/{id}/labels/{labelId}": "workspace",
  "DELETE /api/workspaces/{id}/labels/{labelId}": "workspace",
  "PUT /api/workspaces/{id}/tasks/{ref}/labels/{labelId}": "workspace",
  "DELETE /api/workspaces/{id}/tasks/{ref}/labels/{labelId}": "workspace",
  // Feature 009: workspace templates belong to one workspace; company ones to Admin (FR-024).
  "GET /api/workspaces/{id}/templates": "workspace",
  "POST /api/workspaces/{id}/templates": "workspace",
  "GET /api/workspaces/{id}/templates/{tid}": "workspace",
  "PATCH /api/workspaces/{id}/templates/{tid}": "workspace",
  "DELETE /api/workspaces/{id}/templates/{tid}": "workspace",
  "POST /api/workspaces/{id}/templates/{tid}/columns": "workspace",
  "PATCH /api/workspaces/{id}/templates/{tid}/columns/{cid}": "workspace",
  "DELETE /api/workspaces/{id}/templates/{tid}/columns/{cid}": "workspace",
  "GET /api/workspaces/{id}/templates/{tid}/columns/{cid}/usage": "workspace",
  "PUT /api/workspaces/{id}/workflow-settings": "workspace",
  "GET /api/admin/templates": "deployment_admin",
  "POST /api/admin/templates": "deployment_admin",
  "GET /api/admin/templates/{tid}": "deployment_admin",
  "PATCH /api/admin/templates/{tid}": "deployment_admin",
  "DELETE /api/admin/templates/{tid}": "deployment_admin",
  "POST /api/admin/templates/{tid}/columns": "deployment_admin",
  "PATCH /api/admin/templates/{tid}/columns/{cid}": "deployment_admin",
  "DELETE /api/admin/templates/{tid}/columns/{cid}": "deployment_admin",
  "GET /api/admin/templates/{tid}/columns/{cid}/usage": "deployment_admin",
  "PUT /api/admin/workflow-settings": "deployment_admin",
  "GET /api/workspaces/{id}/projects/{key}/workflow/preview": "workspace",
  "POST /api/workspaces/{id}/projects/{key}/workflow": "workspace",
  // Feature 010: the caller's own workspaces; a named workspace goes through resolveScope.
  "GET /api/search": "self",
  // Feature 011: installations belong to one workspace; storage to the calling plugin's own
  // installation (test/plugins/storage.test.ts covers isolation between installations).
  "GET /api/workspaces/{id}/plugins": "workspace",
  "POST /api/workspaces/{id}/plugins/{pluginId}": "workspace",
  // Feature 012: one installation's routes, found only in the caller's workspace.
  "PATCH /api/workspaces/{id}/installations/{installationId}": "workspace",
  "DELETE /api/workspaces/{id}/installations/{installationId}": "workspace",
  "POST /api/workspaces/{id}/installations/{installationId}/disable": "workspace",
  "POST /api/workspaces/{id}/installations/{installationId}/enable": "workspace",
  "POST /api/workspaces/{id}/installations/{installationId}/settings/{key}/regenerate": "workspace",
  "POST /api/workspaces/{id}/installations/{installationId}/test": "workspace",
  "GET /api/workspaces/{id}/installations/{installationId}/deliveries": "workspace",
  "POST /api/workspaces/{id}/installations/{installationId}/deliveries/{deliveryId}/redeliver":
    "workspace",
  "POST /api/workspaces/{id}/installations/{installationId}/deliveries/redeliver-failed":
    "workspace",
  // The calling plugin's own events only (test/plugins/webhooks.test.ts).
  "GET /api/plugin/events/{eventId}": "self",
  "GET /api/plugin/storage": "self",
  "GET /api/plugin/storage/{key}": "self",
  "PUT /api/plugin/storage/{key}": "self",
  "DELETE /api/plugin/storage/{key}": "self",
};

/** Plausible bodies, so a refusal can't be a validation error in disguise. */
const BODIES: Record<string, unknown> = {
  "PATCH /api/workspaces/{id}": { name: "Hijacked" },
  "POST /api/workspaces/{id}/invitations": { email: "intruder@example.com", role: "admin" },
  "POST /api/workspaces/{id}/members": { userId: "x", role: "admin" },
  "POST /api/workspaces": { name: "Sneaky" },
  "PATCH /api/workspaces/{id}/members/{userId}": { role: "viewer" },
  "POST /api/workspaces/{id}/projects": { name: "Sneaky", key: "SNK" },
  "POST /api/workspaces/{id}/projects/{key}/tasks": { title: "Sneaky" },
  "POST /api/workspaces/{id}/tasks/{ref}/move": { columnId: "wfc_done" },
  "PATCH /api/workspaces/{id}/tasks/{ref}": { title: "Hijacked" },
  "PUT /api/workspaces/{id}/tasks/{ref}/assignees": { userIds: [] },
  "POST /api/workspaces/{id}/tasks/{ref}/reparent": { parent: null },
  "PATCH /api/workspaces/{id}/projects/{key}": { name: "Hijacked" },
  "POST /api/workspaces/{id}/tasks/{ref}/comments": { body: "Sneaky" },
  "PATCH /api/workspaces/{id}/comments/{commentId}": { body: "Hijacked" },
  "POST /api/workspaces/{id}/labels": { name: "Sneaky" },
  "PATCH /api/workspaces/{id}/labels/{labelId}": { name: "Hijacked" },
  "POST /api/workspaces/{id}/templates": { name: "Sneaky", fromTemplateId: "wft_starter" },
  "PATCH /api/workspaces/{id}/templates/{tid}": { name: "Hijacked", version: 1 },
  "POST /api/workspaces/{id}/templates/{tid}/columns": { name: "X", category: "todo", version: 1 },
  "PATCH /api/workspaces/{id}/templates/{tid}/columns/{cid}": { name: "X", version: 1 },
  "DELETE /api/workspaces/{id}/templates/{tid}/columns/{cid}": { version: 1 },
  "PUT /api/workspaces/{id}/workflow-settings": { allowDetach: false },
  "POST /api/workspaces/{id}/projects/{key}/workflow": { action: "detach" },
  "POST /api/workspaces/{id}/plugins/{pluginId}": { settings: {} },
  "PATCH /api/workspaces/{id}/installations/{installationId}": { approveScopes: true },
  "POST /api/workspaces/{id}/installations/{installationId}/test": { event: "task.created" },
  "PUT /api/plugin/storage/{key}": { value: "x" },
};

/** Fills `{param}` placeholders; anything not given becomes a harmless dummy value. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(
    /\{(\w+)\}/g,
    (_, name: string) => values[name] ?? (name === "provider" ? "google" : "x"),
  );
}

async function ourRoutes(): Promise<string[]> {
  const doc = (await buildOpenApiDocument(app, await auth())) as {
    paths: Record<string, Record<string, unknown>>;
  };
  return Object.entries(doc.paths)
    .filter(([path]) => !path.startsWith("/api/auth/"))
    .flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
}

describe("route isolation matrix", () => {
  it("classifies every route in the API contract", async () => {
    const unclassified = (await ourRoutes()).filter((r) => !(r in CLASSIFICATION));
    expect(unclassified, "classify these routes in workspace-matrix.test.ts").toEqual([]);
  });

  it("refuses a workspace A admin on every workspace-scoped route of workspace B", async () => {
    const a = await createWorkspace();
    const b = await createWorkspace();
    const attacker = await signedInUser();
    await addMember(a.id, attacker.id, "admin");
    const bOwner = await signedInUser();
    await addMember(b.id, bOwner.id, "admin");
    const invitationInB = await createInvitationRow({
      workspaceId: b.id,
      inviterId: bOwner.id,
      email: "b@example.com",
    });
    // Feature 003: a real project and task in B, so refusals are about access, not absence.
    const projectInB = await call(
      req(`/api/workspaces/${b.id}/projects`, {
        method: "POST",
        cookie: bOwner.cookie,
        body: { name: "Secret", key: "SEC" },
      }),
    );
    expect(projectInB.status).toBe(201);
    const { project } = (await projectInB.json()) as { project: { id: string; key: string } };
    const taskInB = await call(
      req(`/api/workspaces/${b.id}/projects/SEC/tasks`, {
        method: "POST",
        cookie: bOwner.cookie,
        body: { title: "Secret task" },
      }),
    );
    const { task } = (await taskInB.json()) as { task: { ref: string } };
    // Feature 004: a real comment in B.
    const commentInB = await call(
      req(`/api/workspaces/${b.id}/tasks/${task.ref}/comments`, {
        method: "POST",
        cookie: bOwner.cookie,
        body: { body: "Secret comment" },
      }),
    );
    expect(commentInB.status).toBe(201);
    const { comment } = (await commentInB.json()) as { comment: { id: string } };
    // Feature 008: a real file in B.
    const fileInB = await call(
      uploadRequest(b.id, task.ref, bOwner.cookie, "secret file", { name: "secret.txt" }),
    );
    expect(fileInB.status).toBe(201);
    const { attachment } = (await fileInB.json()) as { attachment: { id: string } };
    // Feature 009: a real label in B.
    const labelInB = await call(
      req(`/api/workspaces/${b.id}/labels`, {
        method: "POST",
        cookie: bOwner.cookie,
        body: { name: "Secret label" },
      }),
    );
    expect(labelInB.status).toBe(201);
    const { label } = (await labelInB.json()) as { label: { id: string } };
    const templateInB = await call(
      req(`/api/workspaces/${b.id}/templates`, {
        method: "POST",
        cookie: bOwner.cookie,
        body: { name: "Secret flow", fromTemplateId: "wft_starter" },
      }),
    );
    expect(templateInB.status).toBe(201);
    const { template: flowInB } = (await templateInB.json()) as {
      template: { id: string; columns: { id: string }[] };
    };

    for (const route of await ourRoutes()) {
      if (CLASSIFICATION[route] !== "workspace") continue;
      const [method, template] = route.split(" ") as [string, string];
      const id = template.startsWith("/api/invitations/") ? invitationInB : b.id;
      const res = await call(
        req(
          fill(template, {
            id,
            userId: bOwner.id,
            key: project.key,
            ref: task.ref,
            columnId: "wfc_todo",
            commentId: comment.id,
            labelId: label.id,
            tid: flowInB.id,
            cid: flowInB.columns[0]?.id ?? "x",
            pluginId: "sample",
            attachmentId: attachment.id,
          }),
          {
            method,
            cookie: attacker.cookie,
            body: method === "GET" ? undefined : (BODIES[route] ?? {}),
          },
        ),
      );
      expect([403, 404], route).toContain(res.status);
      // Feature 004's routes never even admit the workspace exists (FR-020).
      if (/\/(comments|timeline|activity)\b/.test(template)) expect(res.status, route).toBe(404);
    }
    const bComment = await call(
      req(`/api/workspaces/${b.id}/tasks/${task.ref}/timeline?filter=comments`, {
        cookie: bOwner.cookie,
      }),
    );
    expect(
      ((await bComment.json()) as { items: { comment: { body: string } }[] }).items[0]?.comment
        .body,
    ).toBe("Secret comment");
    // A's own admin can't reach B's comment through A's routes either (FR-020).
    for (const method of ["PATCH", "DELETE"]) {
      const res = await call(
        req(`/api/workspaces/${a.id}/comments/${comment.id}`, {
          method,
          cookie: attacker.cookie,
          body: method === "PATCH" ? { body: "Hijacked" } : undefined,
        }),
      );
      expect(res.status, `${method} B's comment via A`).toBe(404);
    }
    // Nothing in B changed.
    const read = await call(
      req(`/api/workspaces/${b.id}/tasks/${task.ref}`, { cookie: bOwner.cookie }),
    );
    expect(
      ((await read.json()) as { task: { title: string; archivedAt: number | null } }).task,
    ).toMatchObject({
      title: "Secret task",
      archivedAt: null,
    });
  });

  it("refuses Viewers on every feature 003 and 004 write", async () => {
    const w = await createWorkspace();
    const owner = await signedInUser();
    const viewer = await signedInUser();
    await addMember(w.id, owner.id, "admin");
    await addMember(w.id, viewer.id, "viewer");
    await call(
      req(`/api/workspaces/${w.id}/projects`, {
        method: "POST",
        cookie: owner.cookie,
        body: { name: "P", key: "VW" },
      }),
    );
    await call(
      req(`/api/workspaces/${w.id}/projects/VW/tasks`, {
        method: "POST",
        cookie: owner.cookie,
        body: { title: "T" },
      }),
    );
    const posted = await call(
      req(`/api/workspaces/${w.id}/tasks/VW-1/comments`, {
        method: "POST",
        cookie: owner.cookie,
        body: { body: "By the owner" },
      }),
    );
    const { comment } = (await posted.json()) as { comment: { id: string } };
    let checked = 0;
    for (const route of await ourRoutes()) {
      const [method, template] = route.split(" ") as [string, string];
      if (method === "GET" || !/\/(projects|tasks|comments)\b/.test(template)) continue;
      // Following is personal, so Viewers may do it (feature 006 research R11).
      if (template.endsWith("/follow")) continue;
      checked++;
      const res = await call(
        req(
          fill(template, {
            id: w.id,
            key: "VW",
            ref: "VW-1",
            columnId: "wfc_todo",
            commentId: comment.id,
          }),
          {
            method,
            cookie: viewer.cookie,
            body: BODIES[route] ?? {},
          },
        ),
      );
      expect(res.status, route).toBe(403);
    }
    expect(checked).toBeGreaterThanOrEqual(14);
  });

  it("refuses non-deployment-admins on every deployment-admin route", async () => {
    const w = await createWorkspace();
    const admin = await signedInUser();
    await addMember(w.id, admin.id, "admin");
    for (const route of await ourRoutes()) {
      if (CLASSIFICATION[route] !== "deployment_admin") continue;
      const [method, template] = route.split(" ") as [string, string];
      const res = await call(
        req(fill(template, { id: w.id, provider: "google" }), {
          method,
          cookie: admin.cookie,
          body: method === "GET" ? undefined : (BODIES[route] ?? {}),
        }),
      );
      expect(res.status, route).toBe(403);
    }
  });

  it("requires a session on every self, workspace and deployment-admin route", async () => {
    for (const route of await ourRoutes()) {
      if (CLASSIFICATION[route] === "public") continue;
      const [method, template] = route.split(" ") as [string, string];
      const res = await call(
        req(fill(template, {}), {
          method,
          body: method === "GET" ? undefined : {},
        }),
      );
      expect(res.status, route).toBe(401);
    }
  });
});
