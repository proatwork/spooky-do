/** Memberships (better-auth `member`, data-model.md `member.role`, `member.user_id`). */

import { sql } from "kysely";
import { newId } from "../lib/ids";
import type { WorkspaceRole } from "../permissions/roles";
import { auditInsert, auditWhenChanged } from "./audit";
import { getDb } from "./db";
import { disableCreatedBy } from "./plugins";
import type { WorkspaceScope } from "./scope";

/** One query: the workspace and, if any, the user's membership in it. */
export async function getWorkspaceAndMembership(
  d1: D1Database,
  workspaceId: string,
  userId: string,
): Promise<{
  workspace: { id: string; name: string; archivedAt: number | null };
  role: WorkspaceRole | null;
} | null> {
  const row = await getDb(d1)
    .k.selectFrom("organization as o")
    .leftJoin("member as m", (j) =>
      j.onRef("m.organizationId", "=", "o.id").on("m.userId", "=", userId),
    )
    .select(["o.id", "o.name", "o.archivedAt", "m.role"])
    .where("o.id", "=", workspaceId)
    .executeTakeFirst();
  if (!row) return null;
  return {
    workspace: { id: row.id, name: row.name, archivedAt: row.archivedAt },
    role: row.role ?? null,
  };
}

export interface MemberRow {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  position: string | null;
  role: WorkspaceRole;
  /** Feature 011: a plugin's own member, managed from Plugins, never picked as an assignee. */
  robot: boolean;
}

export async function listMembers(d1: D1Database, scope: WorkspaceScope): Promise<MemberRow[]> {
  const rows = await getDb(d1)
    .k.selectFrom("member as m")
    .innerJoin("user as u", "u.id", "m.userId")
    .select(["m.userId", "u.name", "u.email", "u.image", "u.position", "m.role", "u.robot"])
    .where("m.organizationId", "=", scope.workspaceId)
    .orderBy("u.name")
    .execute();
  return rows.map((r) => ({ ...r, robot: r.robot === 1 }));
}

export async function isMemberByEmail(
  d1: D1Database,
  scope: WorkspaceScope,
  email: string,
): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("member as m")
    .innerJoin("user as u", "u.id", "m.userId")
    .select("m.id")
    .where("m.organizationId", "=", scope.workspaceId)
    .where("u.email", "=", email)
    .executeTakeFirst();
  return row !== undefined;
}

/** Builds the member insert plus its `member.added` audit entry, for use inside a batch. */
export function addMemberQueries(
  d1: D1Database,
  opts: {
    workspaceId: string;
    user: { id: string; name: string; email: string };
    role: WorkspaceRole;
    actor: { userId: string; name: string; email: string } | null;
    via: "direct" | "invitation" | "auto_join";
  },
) {
  const db = getDb(d1);
  const memberId = newId();
  return [
    db.k.insertInto("member").values({
      id: memberId,
      organizationId: opts.workspaceId,
      userId: opts.user.id,
      role: opts.role,
      createdAt: new Date().toISOString(),
    }),
    auditInsert(d1, {
      action: "member.added",
      actor: opts.actor,
      target: {
        type: "member",
        id: opts.user.id,
        snapshot: { name: opts.user.name, email: opts.user.email },
      },
      workspaceId: opts.workspaceId,
      details: { role: opts.role, via: opts.via },
    }),
  ];
}

export function isUniqueMemberConflict(error: unknown): boolean {
  return String(error).includes("member.organizationId, member.userId");
}

/** Spec FR-009: a deployment admin adds an existing user directly, effective immediately. */
export async function addMemberDirect(
  d1: D1Database,
  scope: WorkspaceScope,
  user: { id: string; name: string; email: string },
  role: WorkspaceRole,
): Promise<void> {
  await getDb(d1).batch(
    addMemberQueries(d1, {
      workspaceId: scope.workspaceId,
      user,
      role,
      actor: scope.actor,
      via: "direct",
    }),
  );
}

export async function isMember(
  d1: D1Database,
  workspaceId: string,
  userId: string,
): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("member")
    .select("id")
    .where("organizationId", "=", workspaceId)
    .where("userId", "=", userId)
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * Admins in the workspace other than `exceptUserId`. FR-015 counts explicit workspace admins only;
 * deployment admins have no member rows (FR-016a).
 */
function otherAdminsExist(d1: D1Database, workspaceId: string, exceptUserId: string) {
  return getDb(d1)
    .k.selectFrom("member")
    .select("id")
    .where("organizationId", "=", workspaceId)
    .where("role", "=", "admin")
    .where("userId", "!=", exceptUserId);
}

export type MemberChange =
  | { ok: true; from: WorkspaceRole }
  | { ok: false; reason: "not_member" | "last_admin" };

/**
 * Changes a member's role (data-model.md `member.role`). The last-admin rule is part of the same
 * UPDATE, so two simultaneous demotions can't leave a workspace without an admin. The audit entry
 * is written in the same batch, only when the update changed a row.
 */
export async function changeRole(
  d1: D1Database,
  scope: WorkspaceScope,
  target: { userId: string; name: string; email: string },
  role: WorkspaceRole,
): Promise<MemberChange> {
  const db = getDb(d1);
  const current = await db.k
    .selectFrom("member")
    .select("role")
    .where("organizationId", "=", scope.workspaceId)
    .where("userId", "=", target.userId)
    .executeTakeFirst();
  if (!current) return { ok: false, reason: "not_member" };
  if (current.role === role) return { ok: true, from: current.role };
  const [updated] = await db.batch([
    db.k
      .updateTable("member")
      .set({ role })
      .where("organizationId", "=", scope.workspaceId)
      .where("userId", "=", target.userId)
      // Decided in SQL on the row's current role, so a concurrent promotion can't slip past.
      .where((eb) =>
        role === "admin"
          ? eb.lit(true)
          : eb.or([
              eb("role", "!=", "admin"),
              eb.exists(otherAdminsExist(d1, scope.workspaceId, target.userId)),
            ]),
      )
      .returning("id"),
    auditWhenChanged(d1, {
      action: "member.role_changed",
      actor: scope.actor,
      target: {
        type: "member",
        id: target.userId,
        snapshot: { name: target.name, email: target.email },
      },
      workspaceId: scope.workspaceId,
      details: { from: current.role, to: role },
    }),
  ]);
  if (!updated?.rows.length) return { ok: false, reason: "last_admin" };
  return { ok: true, from: current.role };
}

/** Removes a member, refusing to remove the last explicit admin (FR-015). Same pattern as changeRole. */
export async function removeMember(
  d1: D1Database,
  scope: WorkspaceScope,
  target: { userId: string; name: string; email: string },
  opts: { bySelf: boolean },
): Promise<MemberChange> {
  const db = getDb(d1);
  const current = await db.k
    .selectFrom("member")
    .select("role")
    .where("organizationId", "=", scope.workspaceId)
    .where("userId", "=", target.userId)
    .executeTakeFirst();
  if (!current) return { ok: false, reason: "not_member" };
  const [deleted] = await db.batch([
    db.k
      .deleteFrom("member")
      .where("organizationId", "=", scope.workspaceId)
      .where("userId", "=", target.userId)
      .where((eb) =>
        eb.or([
          eb("role", "!=", "admin"),
          eb.exists(otherAdminsExist(d1, scope.workspaceId, target.userId)),
        ]),
      )
      .returning("id"),
    auditWhenChanged(d1, {
      action: "member.removed",
      actor: scope.actor,
      target: {
        type: "member",
        id: target.userId,
        snapshot: { name: target.name, email: target.email },
      },
      workspaceId: scope.workspaceId,
      details: { role: current.role, left: opts.bySelf },
    }),
    // Feature 012 R14: what they installed stops, since it can only send what they could see.
    ...disableCreatedBy(
      d1,
      scope.workspaceId,
      target.userId,
      sql<boolean>`not exists (select 1 from member where "organizationId" = ${scope.workspaceId}
        and "userId" = ${target.userId})`,
    ),
  ]);
  if (!deleted?.rows.length) return { ok: false, reason: "last_admin" };
  return { ok: true, from: current.role };
}

export async function memberUserIds(d1: D1Database, workspaceId: string): Promise<string[]> {
  const rows = await getDb(d1)
    .k.selectFrom("member")
    .select("userId")
    .where("organizationId", "=", workspaceId)
    .execute();
  return rows.map((r) => r.userId);
}

/** Auto-join (FR-020): adds a new person to every auto-join workspace with its default role. */
export async function addAutoJoinMemberships(
  d1: D1Database,
  user: { id: string; name: string; email: string },
  workspaces: { id: string; role: WorkspaceRole }[],
): Promise<void> {
  if (workspaces.length === 0) return;
  await getDb(d1).batch(
    workspaces.flatMap((w) =>
      addMemberQueries(d1, {
        workspaceId: w.id,
        user,
        role: w.role,
        actor: null,
        via: "auto_join",
      }),
    ),
  );
}
