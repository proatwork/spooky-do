import { env } from "cloudflare:workers";
import { it } from "vitest";
import {
  addMember,
  callWith,
  createInvitationRow,
  createUser,
  createWorkspace,
  json,
  req,
  signedInUser,
} from "../support/fixtures";
import { PNG_BYTES } from "../support/images";
import { configureProvider } from "../support/oauth";
import { countingD1, expectBudget } from "../support/query-budget";

/**
 * Query budgets (constitution X, contracts/http-api.md) for endpoints not already asserted next to
 * their behaviour tests. Each number matches the contract row.
 */
it("stays within the contract budget on every remaining endpoint", async () => {
  const da = await signedInUser({ role: "deployment_admin" });
  const u = await signedInUser();
  const w = await createWorkspace();
  await addMember(w.id, da.id, "admin");
  await addMember(w.id, u.id, "member");
  await configureProvider("google", { adminId: da.id });
  const counter = countingD1(env.DB);
  await callWith(req("/api/me", { cookie: da.cookie }), { DB: counter.db });
  const BUDGET: Record<string, number> = {
    "POST /me/password": 4,
    "GET /me/accounts": 2,
    "POST /me/accounts/{p}/link": 4,
    "POST /me/last-workspace": 3,
    "PUT /me/avatar": 2,
    "DELETE /me/avatar": 2,
    "POST invitations": 6,
    "POST resend": 6,
    "DELETE invitation": 4,
    "POST accept": 14,
    "POST accept/social": 3,
    deactivate: 4,
    reactivate: 3,
    "admin password": 4,
    "PUT deployment-admin": 3,
    "DELETE deployment-admin": 3,
    "PUT domains": 4,
    "providers test": 5,
    "providers enable": 3,
    "providers only": 4,
    "providers disable": 4,
    restore: 5,
  };
  async function m(label: string, r: Request) {
    const budget = BUDGET[label];
    if (budget === undefined) throw new Error(`no budget for ${label}`);
    return expectBudget(counter, budget, () => callWith(r, { DB: counter.db }));
  }
  await m(
    "POST /me/password",
    req("/api/me/password", {
      method: "POST",
      cookie: u.cookie,
      body: { currentPassword: "correct horse battery", newPassword: "another long password" },
    }),
  );
  await m("GET /me/accounts", req("/api/me/accounts", { cookie: da.cookie }));
  await m(
    "POST /me/accounts/{p}/link",
    req("/api/me/accounts/google/link", { method: "POST", cookie: da.cookie, body: {} }),
  );
  await m(
    "POST /me/last-workspace",
    req("/api/me/last-workspace", {
      method: "POST",
      cookie: da.cookie,
      body: { workspaceId: w.id },
    }),
  );
  await m(
    "PUT /me/avatar",
    new Request("https://ppm.test/api/me/avatar", {
      method: "PUT",
      headers: { cookie: da.cookie, origin: "https://ppm.test", "content-type": "image/png" },
      body: PNG_BYTES,
    }),
  );
  await m("DELETE /me/avatar", req("/api/me/avatar", { method: "DELETE", cookie: da.cookie }));
  const inv = await json<{ invitation: { id: string } }>(
    await m(
      "POST invitations",
      req(`/api/workspaces/${w.id}/invitations`, {
        method: "POST",
        cookie: da.cookie,
        body: { email: "m@acme.com", role: "member" },
      }),
    ),
  );
  const re = await json<{ invitation: { id: string } }>(
    await m(
      "POST resend",
      req(`/api/invitations/${inv.invitation.id}/resend`, {
        method: "POST",
        cookie: da.cookie,
        body: {},
      }),
    ),
  );
  await m(
    "DELETE invitation",
    req(`/api/invitations/${re.invitation.id}`, { method: "DELETE", cookie: da.cookie }),
  );
  const inv2 = await createInvitationRow({
    workspaceId: w.id,
    inviterId: da.id,
    email: "acc@acme.com",
  });
  await m(
    "POST accept",
    req(`/api/invitations/${inv2}/accept`, {
      method: "POST",
      body: { name: "Acc", password: "correct horse battery" },
    }),
  );
  const inv3 = await createInvitationRow({
    workspaceId: w.id,
    inviterId: da.id,
    email: "soc@acme.com",
  });
  await m(
    "POST accept/social",
    req(`/api/invitations/${inv3}/accept/social`, { method: "POST", body: { provider: "google" } }),
  );
  const v = await createUser();
  await m(
    "deactivate",
    req(`/api/admin/users/${v.id}/deactivate`, { method: "POST", cookie: da.cookie, body: {} }),
  );
  await m(
    "reactivate",
    req(`/api/admin/users/${v.id}/reactivate`, { method: "POST", cookie: da.cookie, body: {} }),
  );
  await m(
    "admin password",
    req(`/api/admin/users/${v.id}/password`, {
      method: "POST",
      cookie: da.cookie,
      body: { temporaryPassword: "temporary password 1" },
    }),
  );
  await m(
    "PUT deployment-admin",
    req(`/api/admin/deployment-admins/${v.id}`, { method: "PUT", cookie: da.cookie }),
  );
  await m(
    "DELETE deployment-admin",
    req(`/api/admin/deployment-admins/${v.id}`, { method: "DELETE", cookie: da.cookie }),
  );
  await m(
    "PUT domains",
    req("/api/admin/settings/domains", {
      method: "PUT",
      cookie: da.cookie,
      body: { companyDomains: ["acme.com"], requireCompanyDomains: false, confirm: true },
    }),
  );
  await m(
    "providers test",
    req("/api/admin/providers/google/test", { method: "POST", cookie: da.cookie, body: {} }),
  );
  await m(
    "providers enable",
    req("/api/admin/providers/google/enable", { method: "POST", cookie: da.cookie, body: {} }),
  );
  await m(
    "providers only",
    req("/api/admin/providers/google/provider-only-users", { cookie: da.cookie }),
  );
  await m(
    "providers disable",
    req("/api/admin/providers/google/disable", { method: "POST", cookie: da.cookie, body: {} }),
  );
  await m(
    "restore",
    req(`/api/workspaces/${w.id}/restore`, { method: "POST", cookie: da.cookie, body: {} }),
  );
});
