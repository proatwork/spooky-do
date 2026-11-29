/**
 * Admin → Email (feature 007 User Story 2, contracts/http-api.md "Email setup"): the write-only
 * key, test-before-enable, the test email, audit entries, access and budgets.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { setProviderSender } from "../../src/ports/email";
import { getDb } from "../../src/repositories/db";
import type { EmailSetupView } from "../../src/repositories/email-setup";
import { API_KEY, fakeProvider, permanent, temporary } from "../support/email";
import { call, callWith, json, req, signedInUser, type TestUser } from "../support/fixtures";
import { team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const FORM = {
  provider: "resend",
  apiKey: API_KEY,
  fromName: "PPM",
  fromAddress: "Digest@Example.com",
  appUrl: "https://pm.example.com/",
};

async function admin() {
  return signedInUser({ role: "deployment_admin" });
}

function put(user: TestUser, body: Record<string, unknown>) {
  return call(req("/api/admin/email", { method: "PUT", cookie: user.cookie, body }));
}

function post(user: TestUser, action: "test" | "enable" | "disable") {
  return call(req(`/api/admin/email/${action}`, { method: "POST", cookie: user.cookie, body: {} }));
}

async function view(user: TestUser): Promise<EmailSetupView> {
  return json<EmailSetupView>(await call(req("/api/admin/email", { cookie: user.cookie })));
}

async function auditActions(): Promise<string[]> {
  const rows = await getDb(env.DB)
    .k.selectFrom("audit_log_entry")
    .select(["action", "details"])
    .where("target_type", "=", "email")
    .orderBy("at")
    .execute();
  return rows.map((r) => r.action);
}

async function clearSetup() {
  await env.DB.batch([
    env.DB.prepare("delete from email_setup"),
    env.DB.prepare("delete from email_delivery"),
  ]);
}

describe("email setup (FR-001–FR-007)", () => {
  it("says nothing is set up before the first save", async () => {
    await clearSetup();
    const a = await admin();
    expect(await view(a)).toMatchObject({
      configured: false,
      provider: null,
      hasKey: false,
      enabled: false,
      testNeeded: true,
      recentFailures: 0,
    });
  });

  it("needs a key on the first save, keeps it after, and never returns it (FR-002)", async () => {
    await clearSetup();
    const a = await admin();
    const { apiKey: _key, ...withoutKey } = FORM;
    const refused = await put(a, withoutKey);
    expect(refused.status).toBe(422);
    const saved = await put(a, FORM);
    expect(saved.status).toBe(200);
    const text = await saved.clone().text();
    expect(text).not.toContain(API_KEY);
    expect(await json(saved)).toMatchObject({
      configured: true,
      provider: "resend",
      hasKey: true,
      fromAddress: "digest@example.com",
      appUrl: "https://pm.example.com",
      enabled: false,
      testNeeded: true,
    });
    expect((await put(a, { ...withoutKey, fromName: "Acme PM" })).status).toBe(200);
    const row = await getDb(env.DB)
      .k.selectFrom("email_setup")
      .select(["api_key_enc", "from_name"])
      .executeTakeFirstOrThrow();
    expect(row.api_key_enc.startsWith("$ba$")).toBe(true);
    expect(row.from_name).toBe("Acme PM");
    expect(JSON.stringify(await view(a))).not.toContain(API_KEY);
  });

  it("refuses an address that isn't an https origin", async () => {
    const a = await admin();
    const res = await put(a, { ...FORM, appUrl: "https://pm.example.com/app" });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await json(res))).toContain("appUrl");
  });

  it("sends a test to the admin's own address and logs it (FR-003)", async () => {
    await clearSetup();
    const fake = fakeProvider();
    const a = await admin();
    await put(a, FORM);
    const res = await post(a, "test");
    expect(res.status).toBe(200);
    const body = await json<{ ok: boolean; message: string | null; setup: EmailSetupView }>(res);
    expect(body).toMatchObject({ ok: true, message: null, setup: { testNeeded: false } });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({
      to: a.email,
      from: { name: "PPM", address: "digest@example.com" },
    });
    expect(fake.configs[0]).toMatchObject({ provider: "resend", apiKey: API_KEY });
    const delivery = await getDb(env.DB)
      .k.selectFrom("email_delivery")
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(delivery).toMatchObject({
      kind: "test",
      status: "sent",
      recipient: a.email,
      provider_message_id: "msg-1",
      attempts: 1,
    });
    expect(delivery.id).toBe(fake.sent[0]?.idempotencyKey);
  });

  it("shows the provider's reason when it refuses, without an error status", async () => {
    await clearSetup();
    const fake = fakeProvider();
    fake.next.push(permanent("The example.com domain is not verified."));
    const a = await admin();
    await put(a, FORM);
    const res = await post(a, "test");
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({
      ok: false,
      message: "The example.com domain is not verified.",
      setup: {
        testNeeded: true,
        recentFailures: 1,
        lastTest: { ok: false, message: "The example.com domain is not verified." },
      },
    });
  });

  it("says to save first when there's nothing to test", async () => {
    await clearSetup();
    const a = await admin();
    const res = await post(a, "test");
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ code: "EMAIL_NOT_SET_UP" });
  });

  it("turns on only after a passing test since the last credential change (FR-004)", async () => {
    await clearSetup();
    const fake = fakeProvider();
    const a = await admin();
    await put(a, FORM);
    const early = await post(a, "enable");
    expect(early.status).toBe(409);
    expect(await json(early)).toMatchObject({ code: "EMAIL_TEST_NEEDED" });
    await post(a, "test");
    const on = await post(a, "enable");
    expect(on.status).toBe(200);
    expect(await json(on)).toMatchObject({ enabled: true, testNeeded: false });

    // A name or address change keeps email on; a From address change turns it off.
    const { apiKey: _key, ...withoutKey } = FORM;
    expect(await json(await put(a, { ...withoutKey, fromName: "Other" }))).toMatchObject({
      enabled: true,
    });
    const changed = await json(await put(a, { ...withoutKey, fromAddress: "pm@example.com" }));
    expect(changed).toMatchObject({ enabled: false, testNeeded: true });
    expect((await post(a, "enable")).status).toBe(409);

    // A failed test of a running setup leaves it on and its record unchanged.
    await post(a, "test");
    await post(a, "enable");
    fake.next.push(temporary("Service unavailable"));
    const failed = await json<{ ok: boolean; setup: EmailSetupView }>(await post(a, "test"));
    expect(failed.ok).toBe(false);
    expect(failed.setup).toMatchObject({
      enabled: true,
      // The setup keeps its passing test; the failure is in the answer and the log.
      lastTest: { ok: true, message: null },
    });

    const off = await post(a, "disable");
    expect(await json(off)).toMatchObject({ enabled: false });
  });

  it("doesn't count a test for credentials saved while it was sending (FR-004)", async () => {
    await clearSetup();
    const a = await admin();
    await put(a, FORM);
    const { apiKey: _key, ...withoutKey } = FORM;
    // The provider answers only after another save of a new key.
    let saved = false;
    const restore = setProviderSender(() => ({
      send: async () => {
        if (!saved) {
          saved = true;
          await put(a, { ...withoutKey, apiKey: "re_other_key" });
        }
        return { messageId: "late" };
      },
    }));
    const res = await json<{ ok: boolean; setup: EmailSetupView }>(await post(a, "test"));
    restore();
    expect(res.ok).toBe(true);
    expect(res.setup.testNeeded).toBe(true);
    expect((await post(a, "enable")).status).toBe(409);
  });

  it("records every change in the audit log, never the key (FR-006)", async () => {
    await clearSetup();
    await env.DB.prepare("delete from audit_log_entry where target_type = 'email'").run();
    fakeProvider();
    const a = await admin();
    await put(a, FORM);
    await post(a, "enable"); // refused: no entry
    await post(a, "test");
    await post(a, "enable");
    await post(a, "enable"); // already on: no entry
    await post(a, "disable");
    expect(await auditActions()).toEqual([
      "email.setup_changed",
      "email.tested",
      "email.enabled",
      "email.disabled",
    ]);
    const { results } = await env.DB.prepare(
      "select details, target_snapshot from audit_log_entry where target_type = 'email'",
    ).all();
    expect(JSON.stringify(results)).not.toContain(API_KEY);
    expect(JSON.stringify(results)).toContain("apiKey");
  });

  it("refuses everyone but deployment admins (FR-007)", async () => {
    const t = await team();
    for (const user of [t.admin, t.member, t.outsider]) {
      expect((await call(req("/api/admin/email", { cookie: user.cookie }))).status).toBe(403);
      expect((await put(user, FORM)).status).toBe(403);
      for (const action of ["test", "enable", "disable"] as const) {
        expect((await post(user, action)).status).toBe(403);
      }
    }
    expect((await call(req("/api/admin/email"))).status).toBe(401);
  });

  it("stays within its query budgets", async () => {
    await clearSetup();
    fakeProvider();
    const a = await admin();
    const counter = countingD1(env.DB);
    const withCounter = (r: Request) => callWith(r, { DB: counter.db });
    await withCounter(req("/api/me", { cookie: a.cookie }));
    await expectBudget(counter, 3, () =>
      withCounter(req("/api/admin/email", { cookie: a.cookie })),
    );
    await expectBudget(counter, 4, () =>
      withCounter(req("/api/admin/email", { method: "PUT", cookie: a.cookie, body: FORM })),
    );
    await expectBudget(counter, 4, () =>
      withCounter(req("/api/admin/email/test", { method: "POST", cookie: a.cookie, body: {} })),
    );
    await expectBudget(counter, 4, () =>
      withCounter(req("/api/admin/email/enable", { method: "POST", cookie: a.cookie, body: {} })),
    );
    await expectBudget(counter, 4, () =>
      withCounter(req("/api/admin/email/disable", { method: "POST", cookie: a.cookie, body: {} })),
    );
  });
});
