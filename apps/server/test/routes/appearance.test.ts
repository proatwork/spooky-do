/**
 * Feature 002 appearance on the account (spec FR-016–FR-019, FR-023; contracts/http-api.md
 * `GET /me`, `PATCH /me`, `GET /auth/get-session`).
 */
import { env } from "cloudflare:workers";
import { ACCENTS, THEMES } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { auth, call, callWith, json, req, signedInUser } from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

interface Appearance {
  theme: string;
  accent: string;
}

const patch = (cookie: string, body: unknown) =>
  call(req("/api/me", { method: "PATCH", cookie, body }));

async function stored(userId: string): Promise<Appearance> {
  return getDb(env.DB)
    .k.selectFrom("user")
    .select(["theme", "accent"])
    .where("id", "=", userId)
    .executeTakeFirstOrThrow();
}

describe("appearance on the account", () => {
  it("is Auto and Blue for a new account (FR-017)", async () => {
    const u = await signedInUser();
    const me = await json<{ user: { appearance: Appearance } }>(
      await call(req("/api/me", { cookie: u.cookie })),
    );
    expect(me.user.appearance).toEqual({ theme: "auto", accent: "blue" });
  });

  it("PATCH /me accepts every theme and every accent", async () => {
    const u = await signedInUser();
    for (const theme of THEMES) {
      const res = await patch(u.cookie, { theme });
      expect(res.status).toBe(200);
      expect((await json<{ user: { appearance: Appearance } }>(res)).user.appearance.theme).toBe(
        theme,
      );
    }
    for (const accent of ACCENTS) {
      const res = await patch(u.cookie, { accent });
      expect(res.status).toBe(200);
      const body = await json<{ user: { appearance: Appearance; name: string } }>(res);
      expect(body.user.appearance).toEqual({ theme: THEMES.at(-1), accent });
      expect(body.user.name).toBe(u.name);
    }
    expect(await stored(u.id)).toEqual({ theme: THEMES.at(-1), accent: ACCENTS.at(-1) });
  });

  it("refuses any other value with VALIDATION_FAILED and changes nothing (FR-023)", async () => {
    const u = await signedInUser();
    for (const body of [
      { theme: "system" },
      { theme: "Dark" },
      { accent: "red" },
      { accent: "" },
      { theme: null },
      { accent: 3 },
    ]) {
      const res = await patch(u.cookie, body);
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect((await json(res)).code).toBe("VALIDATION_FAILED");
    }
    expect(await stored(u.id)).toEqual({ theme: "auto", accent: "blue" });
  });

  it("changes only the caller's own row", async () => {
    const ana = await signedInUser();
    const bo = await signedInUser();
    await patch(ana.cookie, { theme: "dark", accent: "teal" });
    expect(await stored(ana.id)).toEqual({ theme: "dark", accent: "teal" });
    expect(await stored(bo.id)).toEqual({ theme: "auto", accent: "blue" });
  });

  it("keeps the name and position when only the appearance changes", async () => {
    const u = await signedInUser();
    await patch(u.cookie, { position: "Designer" });
    const res = await patch(u.cookie, { accent: "rose" });
    expect((await json<{ user: { position: string } }>(res)).user.position).toBe("Designer");
  });

  it("can't be changed through better-auth's own update-user", async () => {
    const u = await signedInUser();
    // Not a public route, so the HTTP path is closed outright.
    const http = await call(
      req("/api/auth/update-user", {
        method: "POST",
        cookie: u.cookie,
        body: { theme: "dark", accent: "teal" },
      }),
    );
    expect(http.status).toBe(404);
    // And the server API refuses the fields because they're `input: false`.
    const a = await auth();
    await a.api
      .updateUser({
        body: { name: "Renamed", theme: "dark", accent: "teal" } as never,
        headers: new Headers({ cookie: u.cookie }),
      })
      .catch(() => undefined);
    expect(await stored(u.id)).toEqual({ theme: "auto", accent: "blue" });
  });

  it("travels with get-session and GET /me", async () => {
    const u = await signedInUser();
    await patch(u.cookie, { theme: "light", accent: "violet" });
    const session = await json<{ user: Appearance }>(
      await call(req("/api/auth/get-session", { cookie: u.cookie })),
    );
    expect(session.user).toMatchObject({ theme: "light", accent: "violet" });
    const me = await json<{ user: { appearance: Appearance } }>(
      await call(req("/api/me", { cookie: u.cookie })),
    );
    expect(me.user.appearance).toEqual({ theme: "light", accent: "violet" });
  });

  it("stays within its query budgets (GET /me 3, PATCH /me 2, get-session 2)", async () => {
    const u = await signedInUser();
    const counter = countingD1(env.DB);
    const withCounter = (r: Request) => callWith(r, { DB: counter.db });
    // Warm the per-isolate auth instance first, as other budget tests do.
    await withCounter(req("/api/me", { cookie: u.cookie }));
    await expectBudget(counter, 3, () => withCounter(req("/api/me", { cookie: u.cookie })));
    await expectBudget(counter, 2, () =>
      withCounter(
        req("/api/me", {
          method: "PATCH",
          cookie: u.cookie,
          body: { theme: "dark", accent: "teal" },
        }),
      ),
    );
    await expectBudget(counter, 2, () =>
      withCounter(req("/api/auth/get-session", { cookie: u.cookie })),
    );
  });
});
