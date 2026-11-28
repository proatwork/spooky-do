/**
 * Unsubscribe links (feature 007 User Story 4; FR-024–FR-027; contracts/http-api.md
 * "Unsubscribe"): no session, the RFC 8058 one-click form from another origin, tampered links,
 * old links, and budgets.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { unsubscribeToken } from "../../src/lib/unsubscribe-token";
import { call, callWith, createUser, json, ORIGIN, req, testConfig } from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

const token = (userId: string) => unsubscribeToken(testConfig().authSecret, userId);

async function frequency(userId: string) {
  return await env.DB.prepare(
    `select "digestFrequency" as f, "digestDueAt" as d from "user" where id = ?`,
  )
    .bind(userId)
    .first<{ f: string; d: number | null }>();
}

/** What a mail provider sends: a form post from its own servers, no cookie (RFC 8058). */
function oneClick(t: string) {
  return new Request(`${ORIGIN}/api/unsubscribe/${t}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: "https://mail.example.net",
    },
    body: "List-Unsubscribe=One-Click",
  });
}

describe("unsubscribe", () => {
  it("checks a link without changing anything, and names only the deployment (FR-025, FR-026)", async () => {
    const u = await createUser();
    const res = await call(req(`/api/unsubscribe/${await token(u.id)}`, { origin: null }));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toEqual({ valid: true, appName: testConfig().appName });
    expect(JSON.stringify(body)).not.toContain(u.email);
    expect((await frequency(u.id))?.f).toBe("daily");
  });

  it("turns digests off with the mail app's one-click post (FR-024)", async () => {
    const u = await createUser();
    await env.DB.prepare(`update "user" set "digestDueAt" = 1 where id = ?`).bind(u.id).run();
    const res = await call(oneClick(await token(u.id)));
    expect(res.status).toBe(204);
    expect(await frequency(u.id)).toEqual({ f: "off", d: null });
  });

  it("turns digests off from the page's button, without signing in", async () => {
    const u = await createUser();
    const res = await call(req(`/api/unsubscribe/${await token(u.id)}`, { method: "POST" }));
    expect(res.status).toBe(204);
    expect((await frequency(u.id))?.f).toBe("off");
  });

  it("works again from an old link after digests were turned back on (US4 scenario 5)", async () => {
    const u = await createUser();
    const t = await token(u.id);
    await call(oneClick(t));
    await env.DB.prepare(`update "user" set "digestFrequency" = 'weekly' where id = ?`)
      .bind(u.id)
      .run();
    expect((await call(oneClick(t))).status).toBe(204);
    expect((await frequency(u.id))?.f).toBe("off");
  });

  it("does nothing with a tampered link (US4 scenario 4)", async () => {
    const [a, b] = await Promise.all([createUser(), createUser()]);
    const t = await token(a.id);
    const forged = `${b.id}.${t.split(".")[1]}`;
    expect((await call(oneClick(forged))).status).toBe(404);
    expect((await frequency(b.id))?.f).toBe("daily");
    expect(await json(await call(req(`/api/unsubscribe/${forged}`)))).toMatchObject({
      valid: false,
    });
    expect((await call(oneClick("junk"))).status).toBe(404);
  });

  it("stays within its budgets: 1 to check, 2 to unsubscribe", async () => {
    const u = await createUser();
    const t = await token(u.id);
    const counter = countingD1(env.DB);
    await expectBudget(counter, 1, () =>
      callWith(req(`/api/unsubscribe/${t}`, { origin: null }), { DB: counter.db }),
    );
    await expectBudget(counter, 2, () =>
      callWith(req(`/api/unsubscribe/${t}`, { method: "POST" }), { DB: counter.db }),
    );
  });

  it("is rate-limited like sign-in", async () => {
    const limited = { limit: async () => ({ success: false }) };
    const res = await callWith(req(`/api/unsubscribe/${await token("x".repeat(32))}`), {
      AUTH_RATE_LIMITER: limited,
    });
    expect(res.status).toBe(429);
  });
});
