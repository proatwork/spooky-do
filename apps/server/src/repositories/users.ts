/** Users (better-auth `user`, data-model.md). Extended by User Stories 2, 3, 7 and 8. */
import { sql } from "kysely";
import { newId } from "../lib/ids";
import { auditInsert, auditWhenChanged } from "./audit";
import { getDb } from "./db";

/** data-model.md `user.email_verified`: set for accounts created by the claim or an invitation. */
export function markEmailVerifiedQuery(d1: D1Database, userId: string) {
  return getDb(d1).k.updateTable("user").set({ emailVerified: 1 }).where("id", "=", userId);
}

export async function setImage(
  d1: D1Database,
  userId: string,
  image: string | null,
): Promise<string | null> {
  const db = getDb(d1);
  const [before] = await db.batch([
    db.k.selectFrom("user").select("image").where("id", "=", userId),
    db.k
      .updateTable("user")
      .set({ image, updatedAt: new Date().toISOString() })
      .where("id", "=", userId),
  ]);
  return (before?.rows[0]?.image as string | null | undefined) ?? null;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  banned: boolean;
  /** Feature 011: a plugin's own user (research R3). */
  robot: boolean;
}

export async function findUserByEmail(d1: D1Database, email: string): Promise<UserSummary | null> {
  const row = await getDb(d1)
    .k.selectFrom("user")
    .select(["id", "name", "email", "banned", "robot"])
    .where("email", "=", email)
    .executeTakeFirst();
  return row ? { ...row, banned: row.banned === 1, robot: row.robot === 1 } : null;
}

export async function findUserById(d1: D1Database, id: string): Promise<UserSummary | null> {
  const row = await getDb(d1)
    .k.selectFrom("user")
    .select(["id", "name", "email", "banned", "robot"])
    .where("id", "=", id)
    .executeTakeFirst();
  return row ? { ...row, banned: row.banned === 1, robot: row.robot === 1 } : null;
}

/** Admin user list page size (contracts/http-api.md `GET /admin/users`). */
export const USERS_PAGE_SIZE = 50;

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  status: "active" | "deactivated";
  isDeploymentAdmin: boolean;
  workspaces: { id: string; name: string; role: string }[];
  sessionCount: number;
}

/**
 * Users ordered by email, 50 per page, with an optional case-insensitive substring filter on name
 * or email. The cursor is the last email of the previous page (emails are unique and lowercase).
 * At the planned scale (about 5,000 users) the substring filter scans the table; that's fine
 * for an admin page and avoids an index for it. One query.
 */
export async function listUsers(
  d1: D1Database,
  opts: { query?: string; cursor?: string; now: number },
): Promise<{ users: AdminUserRow[]; nextCursor: string | null }> {
  const db = getDb(d1);
  let q = db.k
    .selectFrom("user as u")
    .select((eb) => [
      "u.id",
      "u.name",
      "u.email",
      "u.banned",
      "u.role",
      eb
        .selectFrom("session as s")
        .select((e) => e.fn.countAll<number>().as("n"))
        .whereRef("s.userId", "=", "u.id")
        .where("s.expiresAt", ">", new Date(opts.now).toISOString())
        .as("sessionCount"),
      sql<string>`(select coalesce(json_group_array(json_object('id', o.id, 'name', o.name, 'role', m.role)), '[]')
        from member m join organization o on o.id = m.organizationId where m.userId = u.id)`.as(
        "workspaces",
      ),
    ])
    // Feature 011 research R3: plugins' robot users are managed from each workspace's Plugins.
    .where("u.robot", "=", 0)
    .orderBy("u.email")
    .limit(USERS_PAGE_SIZE + 1);
  const term = opts.query?.trim().toLowerCase();
  if (term) {
    q = q.where((eb) =>
      eb.or([
        eb(sql`instr(lower(u.name), ${term})`, ">", 0),
        eb(sql`instr(u.email, ${term})`, ">", 0),
      ]),
    );
  }
  if (opts.cursor) q = q.where("u.email", ">", opts.cursor);
  const rows = await q.execute();
  const page = rows.slice(0, USERS_PAGE_SIZE);
  return {
    users: page.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      status: r.banned === 1 ? "deactivated" : "active",
      isDeploymentAdmin: r.role === "deployment_admin",
      workspaces: JSON.parse(r.workspaces) as AdminUserRow["workspaces"],
      sessionCount: Number(r.sessionCount ?? 0),
    })),
    nextCursor: rows.length > USERS_PAGE_SIZE ? (page.at(-1)?.email ?? null) : null,
  };
}

export async function getEmailVerification(
  d1: D1Database,
  userId: string,
): Promise<{ email: string; verified: boolean } | null> {
  const row = await getDb(d1)
    .k.selectFrom("user")
    .select(["email", "emailVerified"])
    .where("id", "=", userId)
    .executeTakeFirst();
  return row ? { email: row.email, verified: row.emailVerified === 1 } : null;
}

const DEPLOYMENT_ADMIN = "deployment_admin";

/** Other active deployment admins exist (FR-015: the deployment keeps at least one). */
function otherActiveDeploymentAdmins(d1: D1Database, exceptUserId: string) {
  return getDb(d1)
    .k.selectFrom("user")
    .select("id")
    .where("role", "=", DEPLOYMENT_ADMIN)
    .where("banned", "=", 0)
    .where("id", "!=", exceptUserId);
}

type Actor = { userId: string; name: string; email: string };

function userAudit(
  action:
    | "user.deactivated"
    | "user.reactivated"
    | "user.sessions_ended"
    | "user.password_reset_by_admin"
    | "deployment_admin.granted"
    | "deployment_admin.revoked",
  actor: Actor,
  target: UserSummary,
  details: Record<string, unknown> = {},
) {
  return {
    action,
    actor,
    target: {
      type: "user" as const,
      id: target.id,
      snapshot: { name: target.name, email: target.email },
    },
    details,
  };
}

/**
 * Deactivates a user (data-model.md `user.banned`; `user.ban_expires` stays null, deactivation
 * doesn't expire) and ends all their sessions, refusing the last active deployment admin
 * (FR-015). One batch; the CHECK on the last admin is part of the UPDATE.
 */
export async function deactivateUser(
  d1: D1Database,
  target: UserSummary & { role: string },
  actor: Actor,
): Promise<number | "last_admin"> {
  const db = getDb(d1);
  // The audit insert must directly follow the UPDATE: it checks SQLite's changes().
  const [updated, , ended] = await db.batch([
    db.k
      .updateTable("user")
      .set({
        banned: 1,
        banReason: "deactivated",
        banExpires: null,
        updatedAt: new Date().toISOString(),
      })
      .where("id", "=", target.id)
      // Decided in SQL on the row's current role, so a concurrent grant can't slip past.
      .where((eb) =>
        eb.or([
          eb("role", "!=", DEPLOYMENT_ADMIN),
          eb.exists(otherActiveDeploymentAdmins(d1, target.id)),
        ]),
      )
      .returning("id"),
    auditWhenChanged(d1, userAudit("user.deactivated", actor, target)),
    db.k
      .deleteFrom("session")
      .where("userId", "=", target.id)
      .where((eb) =>
        eb.exists(
          eb.selectFrom("user").select("id").where("id", "=", target.id).where("banned", "=", 1),
        ),
      )
      .returning("id"),
  ]);
  if (!updated?.rows.length) return "last_admin";
  return ended?.rows.length ?? 0;
}

export async function reactivateUser(
  d1: D1Database,
  target: UserSummary,
  actor: Actor,
): Promise<void> {
  const db = getDb(d1);
  await db.batch([
    db.k
      .updateTable("user")
      .set({ banned: 0, banReason: null, banExpires: null })
      .where("id", "=", target.id),
    auditInsert(d1, userAudit("user.reactivated", actor, target)),
  ]);
}

export async function endSessions(
  d1: D1Database,
  target: UserSummary,
  actor: Actor,
): Promise<number> {
  const db = getDb(d1);
  const [ended] = await db.batch([
    db.k.deleteFrom("session").where("userId", "=", target.id).returning("id"),
    auditInsert(d1, userAudit("user.sessions_ended", actor, target)),
  ]);
  return ended?.rows.length ?? 0;
}

/** Grants or revokes deployment admin (data-model.md `user.role`), keeping at least one (FR-015). */
export async function setDeploymentAdmin(
  d1: D1Database,
  target: UserSummary,
  grant: boolean,
  actor: Actor,
): Promise<"ok" | "last_admin"> {
  const db = getDb(d1);
  const [updated] = await db.batch([
    db.k
      .updateTable("user")
      .set({ role: grant ? DEPLOYMENT_ADMIN : "user" })
      .where("id", "=", target.id)
      .where((eb) => (grant ? eb.lit(true) : eb.exists(otherActiveDeploymentAdmins(d1, target.id))))
      .returning("id"),
    auditWhenChanged(
      d1,
      userAudit(grant ? "deployment_admin.granted" : "deployment_admin.revoked", actor, target),
    ),
  ]);
  return updated?.rows.length ? "ok" : "last_admin";
}

/**
 * Admin password reset (User Story 7, R14): sets a temporary password, forces a change at next
 * sign-in (data-model.md `user.must_change_password`) and ends every session. One batch.
 */
export async function adminResetPassword(
  d1: D1Database,
  target: UserSummary,
  passwordHash: string,
  actor: Actor,
): Promise<number> {
  const db = getDb(d1);
  const now = new Date().toISOString();
  const [, , ended] = await db.batch([
    db.k
      .insertInto("account")
      .values({
        id: newId(),
        accountId: target.id,
        providerId: "credential",
        userId: target.id,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      })
      .onConflict((oc) =>
        oc
          .columns(["providerId", "accountId"])
          .doUpdateSet({ password: passwordHash, updatedAt: now }),
      ),
    db.k
      .updateTable("user")
      .set({ mustChangePassword: 1, updatedAt: now })
      .where("id", "=", target.id),
    db.k.deleteFrom("session").where("userId", "=", target.id).returning("id"),
    auditInsert(d1, userAudit("user.password_reset_by_admin", actor, target)),
  ]);
  return ended?.rows.length ?? 0;
}

export async function findUserWithRole(
  d1: D1Database,
  id: string,
): Promise<(UserSummary & { role: string }) | null> {
  const row = await getDb(d1)
    .k.selectFrom("user")
    .select(["id", "name", "email", "banned", "robot", "role"])
    .where("id", "=", id)
    .executeTakeFirst();
  return row ? { ...row, banned: row.banned === 1, robot: row.robot === 1 } : null;
}

export async function activeDeploymentAdminIds(d1: D1Database): Promise<string[]> {
  const rows = await getDb(d1)
    .k.selectFrom("user")
    .select("id")
    .where("role", "=", "deployment_admin")
    .where("banned", "=", 0)
    .execute();
  return rows.map((r) => r.id);
}
