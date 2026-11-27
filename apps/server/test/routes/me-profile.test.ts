import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  callWith,
  createWorkspace,
  json,
  PASSWORD,
  req,
  signedInUser,
  signIn,
} from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

const NEW_PASSWORD = "a brand new passphrase";

describe("profile (FR-008b)", () => {
  it("updates name and position, and validates them", async () => {
    const u = await signedInUser();
    const res = await call(
      req("/api/me", {
        method: "PATCH",
        cookie: u.cookie,
        body: { name: "  Ana Pop ", position: "Designer" },
      }),
    );
    expect(res.status).toBe(200);
    expect((await json<{ user: { name: string; position: string } }>(res)).user).toMatchObject({
      name: "Ana Pop",
      position: "Designer",
    });
    const bad = await call(
      req("/api/me", { method: "PATCH", cookie: u.cookie, body: { name: "" } }),
    );
    expect(bad.status).toBe(422);
    expect((await json(bad)).code).toBe("VALIDATION_FAILED");
  });

  it("stays within its query budget (2)", async () => {
    const u = await signedInUser();
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: u.cookie }), { DB: counter.db });
    await expectBudget(counter, 2, () =>
      callWith(req("/api/me", { method: "PATCH", cookie: u.cookie, body: { position: "PM" } }), {
        DB: counter.db,
      }),
    );
  });
});

describe("POST /api/me/password", () => {
  it("requires the current password, enforces 12 characters and ends other sessions", async () => {
    const u = await signedInUser();
    const other = await signIn(u.email);
    const noCurrent = await call(
      req("/api/me/password", {
        method: "POST",
        cookie: u.cookie,
        body: { newPassword: NEW_PASSWORD },
      }),
    );
    expect((await json(noCurrent)).code).toBe("INVALID_CREDENTIALS");
    const wrong = await call(
      req("/api/me/password", {
        method: "POST",
        cookie: u.cookie,
        body: { currentPassword: "nope nope nope", newPassword: NEW_PASSWORD },
      }),
    );
    expect((await json(wrong)).code).toBe("INVALID_CREDENTIALS");
    const short = await call(
      req("/api/me/password", {
        method: "POST",
        cookie: u.cookie,
        body: { currentPassword: PASSWORD, newPassword: "short" },
      }),
    );
    expect((await json(short)).code).toBe("PASSWORD_TOO_SHORT");
    const ok = await call(
      req("/api/me/password", {
        method: "POST",
        cookie: u.cookie,
        body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      }),
    );
    expect(ok.status).toBe(204);
    expect((await call(req("/api/me", { cookie: u.cookie }))).status).toBe(200);
    expect((await call(req("/api/me", { cookie: other }))).status).toBe(401);
    await expect(signIn(u.email, NEW_PASSWORD)).resolves.toBeTruthy();
  });

  it("skips the current password and lifts the guard when a change is required", async () => {
    const u = await signedInUser();
    await getDb(env.DB)
      .k.updateTable("user")
      .set({ mustChangePassword: 1 })
      .where("id", "=", u.id)
      .execute();
    const ok = await call(
      req("/api/me/password", {
        method: "POST",
        cookie: u.cookie,
        body: { newPassword: NEW_PASSWORD },
      }),
    );
    expect(ok.status).toBe(204);
    const user = await getDb(env.DB)
      .k.selectFrom("user")
      .select("mustChangePassword")
      .where("id", "=", u.id)
      .executeTakeFirstOrThrow();
    expect(user.mustChangePassword).toBe(0);
  });
});

describe("MUST_CHANGE_PASSWORD guard", () => {
  it("blocks everything except GET /me, the password change, get-session and sign-out", async () => {
    const w = await createWorkspace();
    const u = await signedInUser();
    await addMember(w.id, u.id, "member");
    await getDb(env.DB)
      .k.updateTable("user")
      .set({ mustChangePassword: 1 })
      .where("id", "=", u.id)
      .execute();
    const blocked = await call(req("/api/workspaces", { cookie: u.cookie }));
    expect(blocked.status).toBe(403);
    expect((await json(blocked)).code).toBe("MUST_CHANGE_PASSWORD");
    expect((await call(req("/api/me", { cookie: u.cookie }))).status).toBe(200);
    expect((await call(req("/api/auth/get-session", { cookie: u.cookie }))).status).toBe(200);
    expect(
      (await call(req("/api/auth/sign-out", { method: "POST", cookie: u.cookie, body: {} })))
        .status,
    ).toBe(200);
  });
});

describe("POST /api/me/last-workspace", () => {
  it("saves a workspace the person belongs to, and answers NOT_FOUND otherwise", async () => {
    const mine = await createWorkspace();
    const theirs = await createWorkspace();
    const u = await signedInUser();
    await addMember(mine.id, u.id, "viewer");
    expect(
      (
        await call(
          req("/api/me/last-workspace", {
            method: "POST",
            cookie: u.cookie,
            body: { workspaceId: mine.id },
          }),
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await call(
          req("/api/me/last-workspace", {
            method: "POST",
            cookie: u.cookie,
            body: { workspaceId: theirs.id },
          }),
        )
      ).status,
    ).toBe(404);
    const row = await getDb(env.DB)
      .k.selectFrom("user")
      .select("lastWorkspaceId")
      .where("id", "=", u.id)
      .executeTakeFirstOrThrow();
    expect(row.lastWorkspaceId).toBe(mine.id);
  });
});
