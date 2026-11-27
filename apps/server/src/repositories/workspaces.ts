/** Workspaces (better-auth `organization`, data-model.md). Extended by User Stories 3 and 5. */
import { sql } from "kysely";
import { newId } from "../lib/ids";
import type { WorkspaceRole } from "../permissions/roles";
import { type AuditEntryInput, auditInsert } from "./audit";
import { getDb } from "./db";
import type { Actor } from "./scope";

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  archivedAt: number | null;
  autoJoinEnabled: boolean;
  autoJoinRole: "member" | "viewer";
}

const SLUG_SUFFIX_LENGTH = 6;
const MAX_SLUG_BASE = 40;

export async function getWorkspace(
  d1: D1Database,
  workspaceId: string,
): Promise<WorkspaceRow | null> {
  const row = await getDb(d1)
    .k.selectFrom("organization")
    .select(["id", "name", "slug", "archivedAt", "autoJoinEnabled", "autoJoinRole"])
    .where("id", "=", workspaceId)
    .executeTakeFirst();
  if (!row) return null;
  return { ...row, autoJoinEnabled: row.autoJoinEnabled === 1 };
}

export function slugFor(name: string, id: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_BASE);
  return `${base || "workspace"}-${id.slice(0, SLUG_SUFFIX_LENGTH).toLowerCase()}`;
}

/** data-model.md `organization.name`: unique among active workspaces, case-insensitively. */
export async function activeNameTaken(
  d1: D1Database,
  name: string,
  exceptId?: string,
): Promise<boolean> {
  let q = getDb(d1)
    .k.selectFrom("organization")
    .select("id")
    .where(sql<string>`lower(name)`, "=", name.toLowerCase())
    .where("archivedAt", "is", null);
  if (exceptId) q = q.where("id", "!=", exceptId);
  return (await q.executeTakeFirst()) !== undefined;
}

export function isActiveNameConflict(error: unknown): boolean {
  return (
    String(error).includes("organization_active_name_uq") ||
    String(error).includes("organization.name")
  );
}

/**
 * Creates a workspace with its creator as an explicit `admin` member (research R7: every
 * workspace starts with one workspace admin, FR-015), plus the audit entry, in one batch.
 */
export async function createWorkspace(
  d1: D1Database,
  name: string,
  creator: Actor,
): Promise<WorkspaceRow> {
  const db = getDb(d1);
  const id = newId();
  const now = new Date().toISOString();
  const slug = slugFor(name, id);
  const audit: AuditEntryInput = {
    action: "workspace.created",
    actor: creator,
    target: { type: "workspace", id, snapshot: { name } },
    workspaceId: id,
  };
  await db.batch([
    db.k.insertInto("organization").values({ id, name, slug, createdAt: now }),
    db.k.insertInto("member").values({
      id: newId(),
      organizationId: id,
      userId: creator.userId,
      role: "admin",
      createdAt: now,
    }),
    auditInsert(d1, audit),
  ]);
  return { id, name, slug, archivedAt: null, autoJoinEnabled: false, autoJoinRole: "member" };
}

export interface WorkspaceForUser {
  id: string;
  name: string;
  role: WorkspaceRole;
  archived: boolean;
}

/**
 * The workspaces a person belongs to (FR-016). Deployment admins get every workspace, with
 * Admin rights (FR-016a). One query.
 */
export async function listWorkspacesForUser(
  d1: D1Database,
  userId: string,
  isDeploymentAdmin: boolean,
  opts: { includeArchived?: boolean } = {},
): Promise<WorkspaceForUser[]> {
  const db = getDb(d1);
  let q = db.k
    .selectFrom("organization as o")
    .leftJoin("member as m", (j) =>
      j.onRef("m.organizationId", "=", "o.id").on("m.userId", "=", userId),
    )
    .select(["o.id", "o.name", "o.archivedAt", "m.role"])
    .orderBy("o.name");
  if (!isDeploymentAdmin) q = q.where("m.userId", "is not", null);
  if (!opts.includeArchived) q = q.where("o.archivedAt", "is", null);
  const rows = await q.execute();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    // FR-016a: a deployment admin is Admin everywhere, even where they also hold a member row.
    role: isDeploymentAdmin ? "admin" : (r.role ?? "admin"),
    archived: r.archivedAt != null,
  }));
}

/** For onboarding: does any workspace, and any invitation, exist yet? One query. */
export async function onboardingProgress(
  d1: D1Database,
): Promise<{ hasWorkspace: boolean; hasInvitation: boolean }> {
  const row = await getDb(d1)
    .k.selectNoFrom((eb) => [
      eb.exists(eb.selectFrom("organization").select("id")).as("hasWorkspace"),
      eb.exists(eb.selectFrom("invitation").select("id")).as("hasInvitation"),
    ])
    .executeTakeFirstOrThrow();
  return { hasWorkspace: Boolean(row.hasWorkspace), hasInvitation: Boolean(row.hasInvitation) };
}

function workspaceAudit(
  action: "workspace.renamed" | "workspace.archived" | "workspace.restored",
  actor: Actor,
  workspace: { id: string; name: string },
  details: Record<string, unknown> = {},
): AuditEntryInput {
  return {
    action,
    actor,
    target: { type: "workspace", id: workspace.id, snapshot: { name: workspace.name } },
    workspaceId: workspace.id,
    details,
  };
}

export async function renameWorkspace(
  d1: D1Database,
  id: string,
  from: string,
  to: string,
  actor: Actor,
): Promise<void> {
  const db = getDb(d1);
  await db.batch([
    db.k.updateTable("organization").set({ name: to }).where("id", "=", id),
    auditInsert(d1, workspaceAudit("workspace.renamed", actor, { id, name: to }, { from, to })),
  ]);
}

/** data-model.md `organization.archived_at`, `organization.archived_by`: archived means read-only (FR-009). */
export async function setArchived(
  d1: D1Database,
  workspace: { id: string; name: string },
  archived: boolean,
  actor: Actor,
) {
  const db = getDb(d1);
  await db.batch([
    db.k
      .updateTable("organization")
      .set(
        archived
          ? { archivedAt: Date.now(), archivedBy: actor.userId }
          : { archivedAt: null, archivedBy: null },
      )
      .where("id", "=", workspace.id),
    auditInsert(
      d1,
      workspaceAudit(archived ? "workspace.archived" : "workspace.restored", actor, workspace),
    ),
  ]);
}

/** Active workspaces with auto-join on (data-model.md `organization.auto_join_enabled`). */
export async function autoJoinWorkspaces(
  d1: D1Database,
): Promise<{ id: string; name: string; role: "member" | "viewer" }[]> {
  const rows = await getDb(d1)
    .k.selectFrom("organization")
    .select(["id", "name", "autoJoinRole"])
    .where("autoJoinEnabled", "=", 1)
    .where("archivedAt", "is", null)
    .execute();
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.autoJoinRole }));
}

/**
 * Sets auto-join (data-model.md `organization.auto_join_enabled`, `organization.auto_join_role`;
 * auto-join never grants admin) and audits it.
 */
export async function setAutoJoin(
  d1: D1Database,
  workspace: { id: string; name: string },
  value: { enabled: boolean; role: "member" | "viewer" },
  actor: Actor,
): Promise<void> {
  const db = getDb(d1);
  await db.batch([
    db.k
      .updateTable("organization")
      .set({ autoJoinEnabled: value.enabled ? 1 : 0, autoJoinRole: value.role })
      .where("id", "=", workspace.id),
    auditInsert(d1, {
      action: "workspace.auto_join_changed",
      actor,
      target: { type: "workspace", id: workspace.id, snapshot: { name: workspace.name } },
      workspaceId: workspace.id,
      details: value,
    }),
  ]);
}
