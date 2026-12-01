/**
 * Append-only audit log (FR-024, data-model.md `audit_log_entry`). There is no update or delete.
 * Where the change is our own write, put `auditInsert()` in the same `batch()` as the change.
 * Where better-auth does the write, call `writeAudit()` from a `hooks.after` (not atomic, R2).
 */
import { type Insertable, type RawBuilder, sql } from "kysely";
import type { AuditLogEntry } from "../db/types";
import { newId } from "../lib/ids";
import { clock } from "../ports/clock";
import { getDb } from "./db";
import type { Actor } from "./scope";

export const AUDIT_ACTIONS = [
  "deployment.claimed",
  "workspace.created",
  "workspace.renamed",
  "workspace.archived",
  "workspace.restored",
  "workspace.auto_join_changed",
  "member.added",
  "member.role_changed",
  "member.removed",
  "invitation.created",
  "invitation.resent",
  "invitation.revoked",
  "invitation.accepted",
  "user.deactivated",
  "user.reactivated",
  "user.sessions_ended",
  "user.password_reset_by_admin",
  "deployment_admin.granted",
  "deployment_admin.revoked",
  "provider.credentials_changed",
  "provider.tested",
  "provider.enabled",
  "provider.disabled",
  "settings.domains_changed",
  "settings.enforcement_changed",
  // Feature 007 research R13.
  "email.setup_changed",
  "email.tested",
  "email.enabled",
  "email.disabled",
  // Feature 009 research R10.
  "template.created",
  "template.updated",
  "template.deleted",
  "template.column_added",
  "template.column_updated",
  "template.column_removed",
  "workflow.settings_changed",
  "label.deleted",
  // Feature 011 research R13.
  "plugin.installed",
  "plugin.settings_changed",
  "plugin.scopes_approved",
  "plugin.uninstalled",
  "plugin.replayed",
  // Feature 012 data-model.md.
  "plugin.disabled",
  "plugin.enabled",
  "plugin.secret_regenerated",
  // Feature 014 data-model.md.
  "project.public_link_enabled",
  "project.public_link_disabled",
  "project.public_link_replaced",
  // Feature 015 data-model.md.
  "backup.started",
  "backup.downloaded",
  // Feature 008 data-model.md: Admin -> Files.
  "storage.location_changed",
  "storage.limits_changed",
] as const satisfies readonly AuditLogEntry["action"][];

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
export type AuditTargetType = AuditLogEntry["target_type"];

export interface AuditEntryInput {
  action: AuditAction;
  /** Null means the system did it, e.g. auto-join. */
  actor: Pick<Actor, "userId" | "name" | "email"> | null;
  target: { type: AuditTargetType; id?: string | null; snapshot?: Record<string, unknown> };
  /** Set for workspace-scoped actions, so workspace admins can read them. */
  workspaceId?: string | null;
  details?: Record<string, unknown>;
}

function toRow(entry: AuditEntryInput): Insertable<AuditLogEntry> {
  return {
    id: newId(),
    at: clock().now(),
    actor_user_id: entry.actor?.userId ?? null,
    actor_snapshot: JSON.stringify(
      entry.actor ? { name: entry.actor.name, email: entry.actor.email } : {},
    ),
    action: entry.action,
    target_type: entry.target.type,
    target_id: entry.target.id ?? null,
    target_snapshot: JSON.stringify(entry.target.snapshot ?? {}),
    workspace_id: entry.workspaceId ?? null,
    details: JSON.stringify(entry.details ?? {}),
  };
}

/** A compiled insert to include in the same `batch()` as the change it records. */
export function auditInsert(d1: D1Database, entry: AuditEntryInput) {
  return getDb(d1).k.insertInto("audit_log_entry").values(toRow(entry));
}

/** For changes written by better-auth (from a `hooks.after`). */
export async function writeAudit(d1: D1Database, entry: AuditEntryInput): Promise<void> {
  await auditInsert(d1, entry).execute();
}

/**
 * An audit insert that only happens when the previous statement in the same batch changed a row
 * (SQLite `changes()`), so a refused conditional write leaves no audit entry.
 */
export function auditWhenChanged(d1: D1Database, entry: AuditEntryInput) {
  const row = toRow(entry);
  const db = getDb(d1).k;
  return db
    .insertInto("audit_log_entry")
    .columns(Object.keys(row) as (keyof typeof row)[])
    .expression(
      db
        .selectNoFrom(Object.entries(row).map(([k, v]) => sql.val(v).as(k)))
        .where(sql<boolean>`changes() > 0`),
    );
}

/** An audit insert that only happens when `guard` holds in the same batch (feature 009 R7). */
export function auditWhen(d1: D1Database, entry: AuditEntryInput, guard: RawBuilder<unknown>) {
  const row = toRow(entry);
  const db = getDb(d1).k;
  return db
    .insertInto("audit_log_entry")
    .columns(Object.keys(row) as (keyof typeof row)[])
    .expression(
      db.selectNoFrom(Object.entries(row).map(([k, v]) => sql.val(v).as(k))).where(guard as never),
    );
}

/** Audit page size (contracts/http-api.md `GET /admin/audit`). */
export const AUDIT_PAGE_SIZE = 50;

export interface AuditCursor {
  at: number;
  id: string;
}

export interface AuditEntryView {
  id: string;
  at: number;
  action: AuditAction;
  actor: { id: string | null; name?: string; email?: string } | null;
  target: { type: AuditTargetType; id: string | null; snapshot: Record<string, unknown> };
  workspaceId: string | null;
  details: Record<string, unknown>;
}

export function encodeAuditCursor(c: AuditCursor): string {
  return btoa(JSON.stringify(c)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function decodeAuditCursor(raw: string): AuditCursor | null {
  try {
    const json = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
    const c = JSON.parse(json) as AuditCursor;
    return typeof c.at === "number" && typeof c.id === "string" ? c : null;
  } catch {
    return null;
  }
}

/**
 * Entries newest first, 50 per page (FR-024), optionally for one workspace. Row-value cursor
 * pagination over the (at, id) and (workspace_id, at, id) indexes (research R18). One query.
 */
export async function listAudit(
  d1: D1Database,
  opts: { workspaceId?: string; cursor?: AuditCursor | null },
): Promise<{ entries: AuditEntryView[]; nextCursor: string | null }> {
  let q = getDb(d1)
    .k.selectFrom("audit_log_entry")
    .selectAll()
    .orderBy("at", "desc")
    .orderBy("id", "desc")
    .limit(AUDIT_PAGE_SIZE + 1);
  if (opts.workspaceId) q = q.where("workspace_id", "=", opts.workspaceId);
  if (opts.cursor) {
    const { at, id } = opts.cursor;
    q = q.where((eb) => eb(eb.refTuple("at", "id"), "<", eb.tuple(at, id)));
  }
  const rows = await q.execute();
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const last = page.at(-1);
  return {
    entries: page.map((r) => {
      const actor = JSON.parse(r.actor_snapshot) as { name?: string; email?: string };
      return {
        id: r.id,
        at: r.at,
        action: r.action,
        actor: r.actor_user_id ? { id: r.actor_user_id, ...actor } : null,
        target: { type: r.target_type, id: r.target_id, snapshot: JSON.parse(r.target_snapshot) },
        workspaceId: r.workspace_id,
        details: JSON.parse(r.details),
      };
    }),
    nextCursor:
      rows.length > AUDIT_PAGE_SIZE && last
        ? encodeAuditCursor({ at: last.at, id: last.id })
        : null,
  };
}
