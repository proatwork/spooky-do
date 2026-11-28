/**
 * The delivery log (feature 007 User Story 5, FR-030–FR-032): newest first, filtered by status,
 * paged; deployment admins only; deleted after 30 days.
 */

import { env } from "cloudflare:workers";
import { DELIVERY_PAGE_SIZE, DELIVERY_RETENTION_MS } from "@ppm/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { newId } from "../../src/lib/ids";
import { getDb } from "../../src/repositories/db";
import { purgeOldDeliveries } from "../../src/repositories/deliveries";
import { call, callWith, json, req, signedInUser } from "../support/fixtures";
import { team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

interface Page {
  items: { id: string; status: string; createdAt: number; recipient: string; kind: string }[];
  nextCursor: string | null;
}

const BASE = Date.parse("2026-11-30T08:00:00Z");

async function seed(n: number, status: (i: number) => "sent" | "failed" | "pending", at = BASE) {
  const rows = Array.from({ length: n }, (_, i) => ({
    id: newId(),
    recipient: `p${i}@example.com`,
    kind: "test" as const,
    status: status(i),
    attempts: 1,
    provider: "resend" as const,
    created_at: at + i * 1000,
    updated_at: at + i * 1000,
  }));
  // D1 allows 100 bound values per statement: 10 rows of 8 columns at a time.
  const db = getDb(env.DB);
  const chunks = [];
  for (let i = 0; i < rows.length; i += 10) {
    chunks.push(db.k.insertInto("email_delivery").values(rows.slice(i, i + 10)));
  }
  await db.batch(chunks);
  return rows;
}

beforeEach(async () => {
  await env.DB.prepare("delete from email_delivery").run();
});

describe("GET /api/admin/email/deliveries", () => {
  it("lists newest first in pages, and filters by status (FR-031)", async () => {
    const a = await signedInUser({ role: "deployment_admin" });
    await seed(DELIVERY_PAGE_SIZE + 5, (i) => (i % 5 === 0 ? "failed" : "sent"));
    const first = await json<Page>(
      await call(req("/api/admin/email/deliveries", { cookie: a.cookie })),
    );
    expect(first.items).toHaveLength(DELIVERY_PAGE_SIZE);
    const times = first.items.map((d) => d.createdAt);
    expect(times).toEqual([...times].sort((x, y) => y - x));
    expect(first.nextCursor).not.toBeNull();
    const second = await json<Page>(
      await call(
        req(`/api/admin/email/deliveries?cursor=${first.nextCursor}`, { cookie: a.cookie }),
      ),
    );
    expect(second.items).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((d) => d.id)).size).toBe(
      DELIVERY_PAGE_SIZE + 5,
    );

    const failed = await json<Page>(
      await call(req("/api/admin/email/deliveries?status=failed", { cookie: a.cookie })),
    );
    expect(failed.items).toHaveLength(11);
    expect(failed.items.every((d) => d.status === "failed")).toBe(true);
    const bad = await call(req("/api/admin/email/deliveries?status=lost", { cookie: a.cookie }));
    expect(bad.status).toBe(422);
  });

  it("is for deployment admins only (FR-007)", async () => {
    const t = await team();
    for (const user of [t.admin, t.member]) {
      const res = await call(req("/api/admin/email/deliveries", { cookie: user.cookie }));
      expect(res.status).toBe(403);
    }
  });

  it("reads one page within its budget", async () => {
    const a = await signedInUser({ role: "deployment_admin" });
    await seed(3, () => "sent");
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: a.cookie }), { DB: counter.db });
    await expectBudget(counter, 3, () =>
      callWith(req("/api/admin/email/deliveries?status=sent", { cookie: a.cookie }), {
        DB: counter.db,
      }),
    );
  });
});

describe("delivery retention (FR-032)", () => {
  it("deletes entries older than 30 days and keeps the rest", async () => {
    const now = BASE + DELIVERY_RETENTION_MS;
    const old = await seed(3, () => "sent", BASE - 10_000);
    const boundary = await seed(1, () => "failed", BASE);
    const fresh = await seed(2, () => "sent", BASE + 60_000);
    expect(await purgeOldDeliveries(env.DB, now)).toBe(old.length);
    const { results } = await env.DB.prepare("select id from email_delivery").all<{ id: string }>();
    expect(new Set(results.map((r) => r.id))).toEqual(
      new Set([...boundary, ...fresh].map((r) => r.id)),
    );
  });

  it("works through more rows than one chunk", async () => {
    await seed(1200, () => "sent", BASE - 2_000_000);
    expect(await purgeOldDeliveries(env.DB, BASE + DELIVERY_RETENTION_MS)).toBe(1200);
  });
});
