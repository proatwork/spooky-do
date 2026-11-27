/**
 * Constitution VI / XI: every route is classified, and no workspace-scoped route lets a member of
 * workspace A reach workspace B. Routes come from the generated OpenAPI document, so a route
 * added later fails this test until it is classified here. No database mocking.
 */
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { buildOpenApiDocument } from "../../src/openapi/document";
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

    for (const route of await ourRoutes()) {
      if (CLASSIFICATION[route] !== "workspace") continue;
      const [method, template] = route.split(" ") as [string, string];
      const id = template.startsWith("/api/invitations/") ? invitationInB : b.id;
      const res = await call(
        req(fill(template, { id, userId: bOwner.id }), {
          method,
          cookie: attacker.cookie,
          body: method === "GET" ? undefined : (BODIES[route] ?? {}),
        }),
      );
      expect([403, 404], route).toContain(res.status);
    }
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
