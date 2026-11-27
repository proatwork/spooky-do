/**
 * Invitations (better-auth `invitation`, data-model.md `invitation.id`,
 * `invitation.organization_id`, `invitation.email`, `invitation.role`, `invitation.status`,
 * `invitation.expires_at`, `invitation.inviter_id`, and `invitation.accepting_at`).
 */
import { INVITATION_EXPIRES_IN_SECONDS } from "../auth/options";
import { newId } from "../lib/ids";
import type { WorkspaceRole } from "../permissions/roles";
import { auditInsert } from "./audit";
import { getDb } from "./db";
import { addMemberQueries } from "./members";
import type { Actor, WorkspaceScope } from "./scope";
import { markEmailVerifiedQuery } from "./users";

/** Research R6: an `accepting` guard older than this is treated as abandoned. */
export const STALE_ACCEPT_MS = 2 * 60 * 1000;
const MS_PER_SECOND = 1000;

export type EffectiveStatus = "pending" | "accepting" | "accepted" | "revoked" | "expired";

export interface InvitationRow {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceArchived: boolean;
  email: string;
  role: WorkspaceRole;
  status: EffectiveStatus;
  expiresAt: string;
  inviterId: string;
  inviterName: string;
  createdAt: string;
}

/** Expiry is evaluated lazily when an invitation is read (data-model.md state transitions). */
export function effectiveStatus(
  row: { status: string; expiresAt: string },
  now: number,
): EffectiveStatus {
  if (row.status === "canceled" || row.status === "rejected") return "revoked";
  if (row.status === "accepted") return "accepted";
  if (row.status === "expired" || Date.parse(row.expiresAt) <= now) return "expired";
  return row.status === "accepting" ? "accepting" : "pending";
}

function baseQuery(d1: D1Database) {
  return getDb(d1)
    .k.selectFrom("invitation as i")
    .innerJoin("organization as o", "o.id", "i.organizationId")
    .innerJoin("user as u", "u.id", "i.inviterId")
    .select([
      "i.id",
      "i.organizationId",
      "o.name as workspaceName",
      "o.archivedAt",
      "i.email",
      "i.role",
      "i.status",
      "i.expiresAt",
      "i.inviterId",
      "u.name as inviterName",
      "i.createdAt",
    ]);
}

type BaseRow = Awaited<ReturnType<ReturnType<typeof baseQuery>["executeTakeFirstOrThrow"]>>;

function toRow(r: BaseRow, now: number): InvitationRow {
  return {
    id: r.id,
    workspaceId: r.organizationId,
    workspaceName: r.workspaceName,
    workspaceArchived: r.archivedAt != null,
    email: r.email,
    role: r.role,
    status: effectiveStatus(r, now),
    expiresAt: r.expiresAt,
    inviterId: r.inviterId,
    inviterName: r.inviterName,
    createdAt: r.createdAt,
  };
}

export async function getInvitation(
  d1: D1Database,
  id: string,
  now: number,
): Promise<InvitationRow | null> {
  const r = await baseQuery(d1).where("i.id", "=", id).executeTakeFirst();
  return r ? toRow(r, now) : null;
}

export async function listPending(
  d1: D1Database,
  scope: WorkspaceScope,
  now: number,
): Promise<InvitationRow[]> {
  const rows = await baseQuery(d1)
    .where("i.organizationId", "=", scope.workspaceId)
    .where("i.status", "in", ["pending", "accepting"])
    .where("i.expiresAt", ">", new Date(now).toISOString())
    .orderBy("i.createdAt", "desc")
    .execute();
  return rows.map((r) => toRow(r, now));
}

export interface NewInvitation {
  id: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: string;
}

/**
 * Creates an invitation, canceling any earlier pending one for the same email in this workspace
 * (resend semantics, `cancelPendingInvitationsOnReInvite`), and audits it. One batch.
 */
export async function createInvitation(
  d1: D1Database,
  scope: WorkspaceScope,
  email: string,
  role: WorkspaceRole,
  now: number,
  action: "invitation.created" | "invitation.resent" = "invitation.created",
): Promise<NewInvitation> {
  const db = getDb(d1);
  const invitation: NewInvitation = {
    id: newId(),
    email,
    role,
    expiresAt: new Date(now + INVITATION_EXPIRES_IN_SECONDS * MS_PER_SECOND).toISOString(),
  };
  await db.batch([
    db.k
      .updateTable("invitation")
      .set({ status: "canceled" })
      .where("organizationId", "=", scope.workspaceId)
      .where("email", "=", email)
      .where("status", "=", "pending"),
    db.k.insertInto("invitation").values({
      id: invitation.id,
      organizationId: scope.workspaceId,
      email,
      role,
      status: "pending",
      expiresAt: invitation.expiresAt,
      createdAt: new Date(now).toISOString(),
      inviterId: scope.actor.userId,
    }),
    auditInsert(d1, {
      action,
      actor: scope.actor,
      target: { type: "invitation", id: invitation.id, snapshot: { email, role } },
      workspaceId: scope.workspaceId,
    }),
  ]);
  return invitation;
}

export async function revokeInvitation(
  d1: D1Database,
  scope: WorkspaceScope,
  inv: InvitationRow,
): Promise<void> {
  const db = getDb(d1);
  await db.batch([
    db.k
      .updateTable("invitation")
      .set({ status: "canceled" })
      .where("id", "=", inv.id)
      .where("status", "=", "pending"),
    auditInsert(d1, {
      action: "invitation.revoked",
      actor: scope.actor,
      target: { type: "invitation", id: inv.id, snapshot: { email: inv.email, role: inv.role } },
      workspaceId: scope.workspaceId,
    }),
  ]);
}

/**
 * Takes the acceptance guard (research R6): `pending` → `accepting`, or takes over an `accepting`
 * guard older than STALE_ACCEPT_MS. True only for the one request that changed the row.
 */
export async function takeAcceptGuard(d1: D1Database, id: string, now: number): Promise<boolean> {
  const result = await getDb(d1)
    .k.updateTable("invitation")
    .set({ status: "accepting", acceptingAt: now })
    .where("id", "=", id)
    .where("expiresAt", ">", new Date(now).toISOString())
    .where((eb) =>
      eb.or([
        eb("status", "=", "pending"),
        eb.and([eb("status", "=", "accepting"), eb("acceptingAt", "<", now - STALE_ACCEPT_MS)]),
      ]),
    )
    .executeTakeFirst();
  return result.numUpdatedRows === 1n;
}

/** After a failed acceptance, the invitation goes back to `pending` so it can be retried. */
export async function releaseAcceptGuard(d1: D1Database, id: string): Promise<void> {
  await getDb(d1)
    .k.updateTable("invitation")
    .set({ status: "pending", acceptingAt: null })
    .where("id", "=", id)
    .where("status", "=", "accepting")
    .execute();
}

/** Marks accepted and audits it; include in the same batch as the membership. */
export function markAcceptedQueries(
  d1: D1Database,
  inv: InvitationRow,
  actor: Pick<Actor, "userId" | "name" | "email">,
) {
  const db = getDb(d1);
  return [
    db.k
      .updateTable("invitation")
      .set({ status: "accepted", acceptingAt: null })
      .where("id", "=", inv.id),
    auditInsert(d1, {
      action: "invitation.accepted",
      actor,
      target: { type: "invitation", id: inv.id, snapshot: { email: inv.email, role: inv.role } },
      workspaceId: inv.workspaceId,
    }),
  ];
}

/**
 * Finishes an acceptance in one batch: optionally marks the email verified (spec FR-021a), adds
 * the membership and marks the invitation accepted, each with its audit entry.
 */
export async function completeAcceptance(
  d1: D1Database,
  inv: InvitationRow,
  user: { id: string; name: string; email: string },
  opts: { verifyEmail: boolean; via?: "invitation" },
): Promise<void> {
  const actor = { userId: user.id, name: user.name, email: user.email };
  await getDb(d1).batch([
    ...(opts.verifyEmail ? [markEmailVerifiedQuery(d1, user.id)] : []),
    ...addMemberQueries(d1, {
      workspaceId: inv.workspaceId,
      user,
      role: inv.role,
      actor,
      via: opts.via ?? "invitation",
    }),
    ...markAcceptedQueries(d1, inv, actor),
  ]);
}
