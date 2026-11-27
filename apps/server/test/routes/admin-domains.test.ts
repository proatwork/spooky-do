import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  call,
  callWith,
  createInvitationRow,
  createUser,
  createWorkspace,
  json,
  req,
  signedInUser,
} from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

const put = (cookie: string, body: Record<string, unknown>) =>
  call(
    req("/api/admin/settings/domains", { method: "PUT", cookie, body: { confirm: true, ...body } }),
  );

describe("company domains (FR-020, FR-021a)", () => {
  it("saves normalized domains and audits the change", async () => {
    const da = await signedInUser({ role: "deployment_admin", email: "boss@acme.com" });
    const res = await put(da.cookie, {
      companyDomains: ["@ACME.com", "acme.io"],
      requireCompanyDomains: false,
    });
    expect(await json(res)).toEqual({
      settings: { companyDomains: ["acme.com", "acme.io"], requireCompanyDomains: false },
    });
    const audit = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select("action")
      .where("action", "=", "settings.domains_changed")
      .execute();
    expect(audit).toHaveLength(1);
  });

  it("rejects bad domains and more than 20", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    expect(
      (
        await json(
          await put(da.cookie, { companyDomains: ["not a domain"], requireCompanyDomains: false }),
        )
      ).code,
    ).toBe("VALIDATION_FAILED");
    const many = Array.from({ length: 21 }, (_, i) => `d${i}.com`);
    expect(
      (await json(await put(da.cookie, { companyDomains: many, requireCompanyDomains: false })))
        .code,
    ).toBe("VALIDATION_FAILED");
  });

  it("requires an explicit confirm to save", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const res = await call(
      req("/api/admin/settings/domains", {
        method: "PUT",
        cookie: da.cookie,
        body: { companyDomains: [], requireCompanyDomains: false },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("previews who enforcement would block: outside and unverified accounts, and outside invitations", async () => {
    const da = await signedInUser({ role: "deployment_admin", email: "chief@acme.com" });
    await createUser({ email: "in@acme.com" });
    const unverified = await createUser({ email: "unver@acme.com", emailVerified: false });
    const outside = await createUser({ email: "out@gmail.com" });
    const w = await createWorkspace();
    await createInvitationRow({ workspaceId: w.id, inviterId: da.id, email: "guest@gmail.com" });
    await createInvitationRow({ workspaceId: w.id, inviterId: da.id, email: "fine@acme.com" });
    const res = await call(
      req("/api/admin/settings/domains/preview", {
        method: "POST",
        cookie: da.cookie,
        body: { companyDomains: ["acme.com"], requireCompanyDomains: true },
      }),
    );
    const preview = await json<{ affectedAccounts: { id: string }[]; affectedInvitations: number }>(
      res,
    );
    expect(preview.affectedAccounts.map((a) => a.id).sort()).toEqual(
      [outside.id, unverified.id].sort(),
    );
    expect(preview.affectedInvitations).toBe(1);
  });

  it("ends the sessions of blocked accounts when enforcement is turned on, and bumps config_version", async () => {
    const da = await signedInUser({ role: "deployment_admin", email: "head@acme.com" });
    const outside = await signedInUser({ email: "free@gmail.com" });
    const v0 = (
      await getDb(env.DB)
        .k.selectFrom("deployment_settings")
        .select("config_version")
        .executeTakeFirstOrThrow()
    ).config_version;
    await put(da.cookie, { companyDomains: ["acme.com"], requireCompanyDomains: true });
    expect((await call(req("/api/me", { cookie: outside.cookie }))).status).toBe(401);
    expect((await call(req("/api/me", { cookie: da.cookie }))).status).toBe(200);
    const v1 = (
      await getDb(env.DB)
        .k.selectFrom("deployment_settings")
        .select("config_version")
        .executeTakeFirstOrThrow()
    ).config_version;
    expect(v1).toBe(v0 + 1);
    const actions = (
      await getDb(env.DB).k.selectFrom("audit_log_entry").select("action").execute()
    ).map((r) => r.action);
    expect(actions).toContain("settings.enforcement_changed");
    await put(da.cookie, { companyDomains: ["acme.com"], requireCompanyDomains: false });
  });

  it("stays within its query budgets (GET 2, preview 3)", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: da.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, () =>
      callWith(req("/api/admin/settings/domains", { cookie: da.cookie }), { DB: counter.db }),
    );
    await expectBudget(counter, 3, () =>
      callWith(
        req("/api/admin/settings/domains/preview", {
          method: "POST",
          cookie: da.cookie,
          body: { companyDomains: ["acme.com"], requireCompanyDomains: true },
        }),
        { DB: counter.db },
      ),
    );
  });
});
