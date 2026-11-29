/**
 * Digest settings (feature 007 User Story 3, contracts/http-api.md "Digest settings"; FR-009,
 * FR-010, FR-012, FR-013): defaults, frequency and time zone saves with the next due time, and
 * what happens while email is off.
 */

import { env } from "cloudflare:workers";
import { nextDigestDue } from "@ppm/shared";
import { beforeEach, describe, expect, it } from "vitest";
import type { DigestSettings } from "../../src/repositories/digest-settings";
import { saveEmailSetup } from "../support/email";
import { call, callWith, json, req, signedInUser, type TestUser } from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

const get = async (u: TestUser) =>
  json<DigestSettings>(await call(req("/api/me/digest", { cookie: u.cookie })));
const put = (u: TestUser, body: unknown) =>
  call(req("/api/me/digest", { method: "PUT", cookie: u.cookie, body }));

async function dueAt(userId: string) {
  return (
    await env.DB.prepare(`select "digestDueAt" as d from "user" where id = ?`)
      .bind(userId)
      .first<{ d: number | null }>()
  )?.d;
}

beforeEach(async () => {
  await env.DB.prepare("delete from email_setup").run();
});

describe("digest settings", () => {
  it("start daily, in no time zone, and say email isn't available yet (FR-009, FR-012)", async () => {
    const u = await signedInUser();
    expect(await get(u)).toEqual({
      frequency: "daily",
      timeZone: null,
      nextDigestAt: null,
      emailAvailable: false,
    });
  });

  it("say when the next digest is due once email is on (FR-013)", async () => {
    const admin = await signedInUser({ role: "deployment_admin" });
    await saveEmailSetup(admin.id);
    const s = await get(admin);
    expect(s.emailAvailable).toBe(true);
    expect(s.nextDigestAt).toBeGreaterThan(Date.now());
    expect(new Date(s.nextDigestAt as number).getUTCHours()).toBe(8);
  });

  it("save the frequency and time zone with the next due time (research R3)", async () => {
    const u = await signedInUser();
    await saveEmailSetup(u.id);
    const res = await put(u, { frequency: "weekly", timeZone: "Europe/Bucharest" });
    expect(res.status).toBe(200);
    const s = await json<DigestSettings>(res);
    expect(s).toMatchObject({ frequency: "weekly", timeZone: "Europe/Bucharest" });
    const due = s.nextDigestAt as number;
    expect(new Date(due).getUTCDay()).toBe(1); // Monday
    expect(await dueAt(u.id)).toBe(due);
    // It arrives with the session from now on.
    expect(await get(u)).toMatchObject({ frequency: "weekly", timeZone: "Europe/Bucharest" });
    const me = await json<{ user: { timeZone: string } }>(
      await call(req("/api/me", { cookie: u.cookie })),
    );
    expect(me.user.timeZone).toBe("Europe/Bucharest");

    const off = await json<DigestSettings>(await put(u, { frequency: "off" }));
    expect(off).toMatchObject({ frequency: "off", nextDigestAt: null });
    expect(await dueAt(u.id)).toBeNull();
  });

  it("keep a digest that's due when the time zone changes or nothing changes (US3 scenario 3)", async () => {
    const u = await signedInUser();
    await put(u, { frequency: "daily", timeZone: "UTC" });
    const soon = Date.now() + 60_000;
    await env.DB.prepare(`update "user" set "digestDueAt" = ? where id = ?`).bind(soon, u.id).run();
    // Nothing changes: the due time stays.
    await put(u, { frequency: "daily" });
    await put(u, {});
    expect(await dueAt(u.id)).toBe(soon);
    // A new zone whose 08:00 comes later keeps the digest already due, so no day is skipped.
    await put(u, { timeZone: "Pacific/Kiritimati" });
    const later = nextDigestDue("daily", "Pacific/Kiritimati", Date.now()) as number;
    expect(await dueAt(u.id)).toBe(Math.min(soon, later));
    // A new frequency schedules afresh.
    await put(u, { frequency: "weekly" });
    expect(new Date((await dueAt(u.id)) as number).getTime()).toBe(
      nextDigestDue("weekly", "Pacific/Kiritimati", Date.now()) as number,
    );
  });

  it("refuse time zones Intl doesn't know and unknown fields", async () => {
    const u = await signedInUser();
    const bad = await put(u, { timeZone: "Mars/Olympus" });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(await json(bad))).toContain("timeZone");
    expect((await put(u, { frequency: "hourly" })).status).toBe(422);
    expect((await put(u, { digestDueAt: 1 })).status).toBe(422);
  });

  it("are only the caller's own", async () => {
    const [a, b] = await Promise.all([signedInUser(), signedInUser()]);
    await put(a, { frequency: "off" });
    expect((await get(b)).frequency).toBe("daily");
  });

  it("stay within their budgets", async () => {
    const u = await signedInUser();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: u.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req("/api/me/digest", { cookie: u.cookie }), { DB: counter.db }),
    );
    await expectBudget(counter, 3, () =>
      callWith(
        req("/api/me/digest", { method: "PUT", cookie: u.cookie, body: { frequency: "weekly" } }),
        { DB: counter.db },
      ),
    );
    await expectBudget(counter, 3, () =>
      callWith(req("/api/me/notification-settings", { cookie: u.cookie }), { DB: counter.db }),
    );
    await expectBudget(counter, 3, () =>
      callWith(
        req("/api/me/notification-settings", {
          method: "PUT",
          cookie: u.cookie,
          body: { status: false, email: { comment: false } },
        }),
        { DB: counter.db },
      ),
    );
  });
});
