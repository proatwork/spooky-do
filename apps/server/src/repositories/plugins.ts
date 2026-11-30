/**
 * Plugin installations (feature 011 data-model.md `plugin_installation`, research R3, R9; feature
 * 012 research R1, R2, R5). Installing creates the plugin's robot user and member, unless another
 * live installation of the same plugin in the workspace already has them, in one batch with the
 * installation and its audit entry. Uninstalling removes the member once no installation shares
 * it, deletes storage and fails pending deliveries; the robot user stays so past changes stay
 * attributed.
 */
import type { PluginDisabledReason, PluginScope } from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";
import { newId } from "../lib/ids";
import { clock } from "../ports/clock";
import { auditWhenChanged } from "./audit";
import { raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

/** The robot's email: never deliverable, never a sign-in (research R3). */
export const ROBOT_EMAIL_DOMAIN = "plugins.invalid";
/** What the log says about deliveries still pending when their plugin was uninstalled. */
export const UNINSTALLED_ANSWER = "Uninstalled before delivery.";
/** What the log says about deliveries still pending when their installation was disabled. */
export const DISABLED_ANSWER = "Disabled";

export interface InstallationRecord {
  id: string;
  pluginId: string;
  /** The admin's name for it; null means the plugin's name. */
  name: string | null;
  robot: { userId: string; name: string };
  scopes: PluginScope[];
  scopesVersion: number;
  settings: Record<string, string | boolean>;
  /** Null: every event the manifest subscribes to. */
  events: string[] | null;
  /** Null: the whole workspace. */
  projectIds: string[] | null;
  disabledAt: number | null;
  disabledReason: PluginDisabledReason | null;
  consecutiveFailures: number;
  baseUrl: string;
  installedAt: number;
  installedBy: string;
  failed: number;
}

interface InstallationRow {
  id: string;
  plugin_id: string;
  name: string | null;
  robot_user_id: string;
  robot_name: string;
  scopes: string;
  scopes_version: number;
  settings: string;
  events: string | null;
  project_ids: string | null;
  disabled_at: number | null;
  disabled_reason: string | null;
  consecutive_failures: number;
  base_url: string;
  installed_at: number;
  installed_by: string;
  failed: number;
}

const parseList = (json: string | null) => (json === null ? null : (JSON.parse(json) as string[]));

function toRecord(r: InstallationRow): InstallationRecord {
  return {
    id: r.id,
    pluginId: r.plugin_id,
    name: r.name,
    robot: { userId: r.robot_user_id, name: r.robot_name },
    scopes: JSON.parse(r.scopes) as PluginScope[],
    scopesVersion: r.scopes_version,
    settings: JSON.parse(r.settings) as Record<string, string | boolean>,
    events: parseList(r.events),
    projectIds: parseList(r.project_ids),
    disabledAt: r.disabled_at,
    disabledReason: r.disabled_reason as PluginDisabledReason | null,
    consecutiveFailures: r.consecutive_failures,
    baseUrl: r.base_url,
    installedAt: r.installed_at,
    installedBy: r.installed_by,
    failed: r.failed,
  };
}

function installationsQuery(d1: D1Database, workspaceId: string) {
  return getDb(d1)
    .k.selectFrom("plugin_installation as i")
    .innerJoin("user as u", "u.id", "i.robot_user_id")
    .select((eb) => [
      "i.id",
      "i.plugin_id",
      "i.name",
      "i.robot_user_id",
      "u.name as robot_name",
      "i.scopes",
      "i.scopes_version",
      "i.settings",
      "i.events",
      "i.project_ids",
      "i.disabled_at",
      "i.disabled_reason",
      "i.consecutive_failures",
      "i.base_url",
      "i.installed_at",
      "i.installed_by",
      eb
        .selectFrom("plugin_delivery as d")
        .select((e) => e.fn.countAll<number>().as("n"))
        .whereRef("d.installation_id", "=", "i.id")
        .where("d.status", "=", "failed")
        .as("failed"),
    ])
    .where("i.workspace_id", "=", workspaceId)
    .where("i.uninstalled_at", "is", null);
}

/** The workspace's live installations, with their failed delivery counts. One query. */
export async function listInstallations(
  d1: D1Database,
  scope: WorkspaceScope,
): Promise<InstallationRecord[]> {
  const rows = (await installationsQuery(d1, scope.workspaceId)
    .orderBy("i.installed_at")
    .orderBy("i.id")
    .execute()) as InstallationRow[];
  return rows.map(toRecord);
}

/** One live installation in the workspace, by ID, or null. One query. */
export async function getInstallation(
  d1: D1Database,
  scope: WorkspaceScope,
  installationId: string,
): Promise<InstallationRecord | null> {
  const row = (await installationsQuery(d1, scope.workspaceId)
    .where("i.id", "=", installationId)
    .executeTakeFirst()) as InstallationRow | undefined;
  return row ? toRecord(row) : null;
}

export interface InstallInput {
  pluginId: string;
  /** The plugin's name, for its robot member and the audit entry. */
  pluginName: string;
  version: string;
  scopes: readonly PluginScope[];
  settings: Record<string, string | boolean>;
  name: string | null;
  events: string[] | null;
  projectIds: string[] | null;
  baseUrl: string;
  /** At most this many live installations of the plugin per workspace (1 unless `instances`). */
  max: number;
}

/**
 * Installs a plugin (011 FR-003, 012 FR-001, FR-002): the robot user and member only when no live
 * installation of the plugin exists here, the installation sharing that robot, and the audit
 * entry, in one batch, which D1 runs as one transaction. Returns null when the workspace already
 * has `max` live installations of it. One query.
 */
export async function installPlugin(
  d1: D1Database,
  scope: WorkspaceScope,
  input: InstallInput,
): Promise<InstallationRecord | null> {
  const db = getDb(d1);
  const now = clock().now();
  const iso = new Date(now).toISOString();
  const id = newId();
  const newRobotId = newId();
  // Emails are stored lowercase (0001's CHECK).
  const email = `${id.toLowerCase()}@${ROBOT_EMAIL_DOMAIN}`;
  const live = sql`select robot_user_id from plugin_installation
    where workspace_id = ${scope.workspaceId} and plugin_id = ${input.pluginId}
      and uninstalled_at is null`;
  const [, , inserted] = await db.batch([
    raw(
      db,
      sql`insert into "user" (id, name, email, "emailVerified", robot, "digestFrequency",
          "createdAt", "updatedAt")
        select ${newRobotId}, ${input.pluginName}, ${email}, 0, 1, 'off', ${iso}, ${iso}
        where not exists (${live})`,
    ),
    raw(
      db,
      sql`insert into member (id, "organizationId", "userId", role, "createdAt")
        select ${newId()}, ${scope.workspaceId}, ${newRobotId}, 'member', ${iso}
        where not exists (${live})`,
    ),
    raw(
      db,
      sql`insert into plugin_installation (id, workspace_id, plugin_id, name, robot_user_id,
          scopes, scopes_version, settings, events, project_ids, base_url, installed_by,
          installed_at, updated_at)
        select ${id}, ${scope.workspaceId}, ${input.pluginId}, ${input.name},
          coalesce((${live} order by installed_at limit 1), ${newRobotId}),
          ${JSON.stringify(input.scopes)}, 1, ${JSON.stringify(input.settings)},
          ${input.events === null ? null : JSON.stringify(input.events)},
          ${input.projectIds === null ? null : JSON.stringify(input.projectIds)},
          ${input.baseUrl}, ${scope.actor.userId}, ${now}, ${now}
        where (select count(*) from (${live})) < ${input.max}
        returning robot_user_id`,
    ),
    auditWhenChanged(d1, {
      action: "plugin.installed",
      actor: scope.actor,
      target: {
        type: "plugin",
        id,
        snapshot: { pluginId: input.pluginId, name: input.name ?? input.pluginName },
      },
      workspaceId: scope.workspaceId,
      details: { version: input.version, scopes: input.scopes },
    }),
  ]);
  const robotUserId = inserted?.rows[0]?.robot_user_id as string | undefined;
  if (!robotUserId) return null;
  return {
    id,
    pluginId: input.pluginId,
    name: input.name,
    robot: { userId: robotUserId, name: input.pluginName },
    scopes: [...input.scopes],
    scopesVersion: 1,
    settings: input.settings,
    events: input.events,
    projectIds: input.projectIds,
    disabledAt: null,
    disabledReason: null,
    consecutiveFailures: 0,
    baseUrl: input.baseUrl,
    installedAt: now,
    installedBy: scope.actor.userId,
    failed: 0,
  };
}

/** The setting keys whose stored value differs (a re-entered secret counts as changed). */
function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => before[k] !== after[k])
    .sort();
}

export interface InstallationChange {
  settings?: Record<string, string | boolean>;
  approveScopes?: readonly PluginScope[];
  name?: string | null;
  events?: string[] | null;
  projectIds?: string[] | null;
  /** Set when the change is a regenerated secret (012 R6): audited as such, not as settings. */
  regenerated?: string;
  baseUrl: string;
}

const auditTarget = (current: InstallationRecord) => ({
  type: "plugin" as const,
  id: current.id,
  snapshot: { pluginId: current.pluginId, name: current.name ?? current.robot.name },
});

/**
 * Changes settings, name, filters and/or approves the manifest's current scopes (011 FR-004,
 * FR-005; 012 FR-003). Approving bumps `scopes_version`, so tokens minted before stop working.
 * Only the columns this change touches are written. One query.
 */
export async function updateInstallation(
  d1: D1Database,
  scope: WorkspaceScope,
  current: InstallationRecord,
  change: InstallationChange,
): Promise<InstallationRecord | null> {
  const db = getDb(d1);
  const now = clock().now();
  const target = auditTarget(current);
  const json = (v: string[] | null) => (v === null ? null : JSON.stringify(v));
  const filtersChanged =
    change.name !== undefined || change.events !== undefined || change.projectIds !== undefined;
  const [updated] = await db.batch([
    db.k
      .updateTable("plugin_installation")
      .set((eb) => ({
        ...(change.settings ? { settings: JSON.stringify(change.settings) } : {}),
        ...(change.approveScopes
          ? {
              scopes: JSON.stringify(change.approveScopes),
              scopes_version: eb("scopes_version", "+", 1),
            }
          : {}),
        ...(change.name !== undefined ? { name: change.name } : {}),
        ...(change.events !== undefined ? { events: json(change.events) } : {}),
        ...(change.projectIds !== undefined ? { project_ids: json(change.projectIds) } : {}),
        base_url: change.baseUrl,
        updated_at: now,
      }))
      .where("id", "=", current.id)
      .where("uninstalled_at", "is", null),
    ...(change.settings && change.regenerated
      ? [
          auditWhenChanged(d1, {
            action: "plugin.secret_regenerated",
            actor: scope.actor,
            target,
            workspaceId: scope.workspaceId,
            details: { key: change.regenerated },
          }),
        ]
      : []),
    ...((change.settings && !change.regenerated) || filtersChanged
      ? [
          auditWhenChanged(d1, {
            action: "plugin.settings_changed",
            actor: scope.actor,
            target,
            workspaceId: scope.workspaceId,
            // Keys only: values may be secrets.
            details: {
              keys: change.settings ? changedKeys(current.settings, change.settings) : [],
              ...(change.name !== undefined ? { name: change.name } : {}),
              ...(change.events !== undefined ? { events: change.events } : {}),
              ...(change.projectIds !== undefined ? { projectIds: change.projectIds } : {}),
            },
          }),
        ]
      : []),
    ...(change.approveScopes
      ? [
          auditWhenChanged(d1, {
            action: "plugin.scopes_approved",
            actor: scope.actor,
            target,
            workspaceId: scope.workspaceId,
            details: { from: current.scopes, to: change.approveScopes },
          }),
        ]
      : []),
  ]);
  // Uninstalled in the meantime.
  if ((updated?.changes ?? 0) === 0) return null;
  return {
    ...current,
    settings: change.settings ?? current.settings,
    scopes: [...(change.approveScopes ?? current.scopes)],
    scopesVersion: current.scopesVersion + (change.approveScopes ? 1 : 0),
    name: change.name !== undefined ? change.name : current.name,
    events: change.events !== undefined ? change.events : current.events,
    projectIds: change.projectIds !== undefined ? change.projectIds : current.projectIds,
    baseUrl: change.baseUrl,
  };
}

/** Fails an installation's pending deliveries with `answer`, so none is sent. */
function failPending(d1: D1Database, installationId: string, answer: string, now: number) {
  return getDb(d1)
    .k.updateTable("plugin_delivery")
    .set({ status: "failed", last_answer: answer, updated_at: now })
    .where("installation_id", "=", installationId)
    .where("status", "=", "pending");
}

/**
 * Uninstalls (011 FR-003, 012 FR-002): the installation ends, so its tokens stop at once; its
 * storage goes; pending deliveries are failed so none is sent; the robot's member goes once no
 * other live installation shares it. The robot user and the delivery history stay. One query.
 */
export async function uninstallPlugin(
  d1: D1Database,
  scope: WorkspaceScope,
  current: InstallationRecord,
): Promise<void> {
  const db = getDb(d1);
  const now = clock().now();
  await db.batch([
    db.k
      .updateTable("plugin_installation")
      .set({ uninstalled_at: now, updated_at: now })
      .where("id", "=", current.id)
      .where("uninstalled_at", "is", null),
    auditWhenChanged(d1, {
      action: "plugin.uninstalled",
      actor: scope.actor,
      target: auditTarget(current),
      workspaceId: scope.workspaceId,
    }),
    db.k
      .deleteFrom("member")
      .where("organizationId", "=", scope.workspaceId)
      .where("userId", "=", current.robot.userId)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom("plugin_installation")
              .select("id")
              .where("robot_user_id", "=", current.robot.userId)
              .where("uninstalled_at", "is", null),
          ),
        ),
      ),
    db.k.deleteFrom("plugin_storage").where("installation_id", "=", current.id),
    failPending(d1, current.id, UNINSTALLED_ANSWER, now),
    db.k
      .updateTable("plugin_run")
      .set({ status: "failed" })
      .where("installation_id", "=", current.id)
      .where("status", "=", "pending"),
  ]);
}

/**
 * Disables an installation by hand (012 FR-006): no deliveries are recorded or sent for it, and
 * waiting ones are failed. Returns false when it was already disabled or is gone. One query.
 */
export async function disableInstallation(
  d1: D1Database,
  scope: WorkspaceScope,
  current: InstallationRecord,
): Promise<boolean> {
  const db = getDb(d1);
  const now = clock().now();
  const [updated] = await db.batch([
    db.k
      .updateTable("plugin_installation")
      .set({ disabled_at: now, disabled_reason: "admin", updated_at: now })
      .where("id", "=", current.id)
      .where("uninstalled_at", "is", null)
      .where("disabled_at", "is", null),
    auditWhenChanged(d1, {
      action: "plugin.disabled",
      actor: scope.actor,
      target: auditTarget(current),
      workspaceId: scope.workspaceId,
      details: { reason: "admin" },
    }),
    failPending(d1, current.id, DISABLED_ANSWER, now),
  ]);
  return (updated?.changes ?? 0) > 0;
}

/**
 * Enables a disabled installation (012 FR-006, FR-012): the failure count starts over, and an
 * admin who enables one whose creator left becomes its creator. One query.
 */
export async function enableInstallation(
  d1: D1Database,
  scope: WorkspaceScope,
  current: InstallationRecord,
): Promise<boolean> {
  const db = getDb(d1);
  const now = clock().now();
  const [updated] = await db.batch([
    db.k
      .updateTable("plugin_installation")
      .set((eb) => ({
        disabled_at: null,
        disabled_reason: null,
        consecutive_failures: 0,
        installed_by: eb
          .case()
          .when("disabled_reason", "=", "creator_left")
          .then(scope.actor.userId)
          .else(eb.ref("installed_by"))
          .end(),
        updated_at: now,
      }))
      .where("id", "=", current.id)
      .where("uninstalled_at", "is", null)
      .where("disabled_at", "is not", null),
    auditWhenChanged(d1, {
      action: "plugin.enabled",
      actor: scope.actor,
      target: auditTarget(current),
      workspaceId: scope.workspaceId,
      details: { reason: current.disabledReason },
    }),
  ]);
  return (updated?.changes ?? 0) > 0;
}

/**
 * The statements that disable the live installations a member created when they leave the
 * workspace (012 R14), for `removeMember`'s batch. Guarded by `removed`, which holds only when
 * the member row is gone.
 */
export function disableCreatedBy(
  d1: D1Database,
  workspaceId: string,
  userId: string,
  removed: RawBuilder<boolean>,
) {
  const db = getDb(d1);
  const now = clock().now();
  const theirs = sql`select id from plugin_installation where workspace_id = ${workspaceId}
    and installed_by = ${userId} and uninstalled_at is null and disabled_at is null`;
  return [
    raw(
      db,
      sql`update plugin_delivery set status = 'failed', last_answer = ${DISABLED_ANSWER},
          updated_at = ${now}
        where status = 'pending' and installation_id in (${theirs}) and ${removed}`,
    ),
    raw(
      db,
      sql`insert into audit_log_entry (id, at, actor_user_id, actor_snapshot, action, target_type,
          target_id, target_snapshot, workspace_id, details)
        select lower(hex(randomblob(16))), ${now}, null, '{}', 'plugin.disabled', 'plugin', i.id,
          json_object('pluginId', i.plugin_id, 'name', coalesce(i.name, i.plugin_id)),
          ${workspaceId}, '{"reason":"creator_left"}'
        from plugin_installation i where i.id in (${theirs}) and ${removed}`,
    ),
    raw(
      db,
      sql`update plugin_installation set disabled_at = ${now}, disabled_reason = 'creator_left',
          updated_at = ${now}
        where id in (${theirs}) and ${removed}`,
    ),
    // Already off for another reason: it now waits for a new creator too (review finding), so
    // turning it back on hands it to that admin. Last, because `theirs` is re-read each time.
    raw(
      db,
      sql`update plugin_installation set disabled_reason = 'creator_left', updated_at = ${now}
        where workspace_id = ${workspaceId} and installed_by = ${userId}
          and uninstalled_at is null and disabled_at is not null and ${removed}`,
    ),
  ];
}

export interface TokenInstallation {
  id: string;
  plugin_id: string;
  workspace_id: string;
  scopes: string;
  robot_user_id: string;
  name: string;
  email: string;
  archived_at: number | null;
}

/**
 * The live installation a verified token names, with its robot and workspace state (research
 * R4): a token for an uninstalled installation, or minted before new scopes were approved, finds
 * nothing. One query, in place of the session lookup.
 */
export async function tokenInstallation(
  d1: D1Database,
  claims: { installationId: string; pluginId: string; scopesVersion: number },
): Promise<TokenInstallation | null> {
  const row = await getDb(d1)
    .k.selectFrom("plugin_installation as i")
    .innerJoin("user as u", "u.id", "i.robot_user_id")
    .innerJoin("organization as o", "o.id", "i.workspace_id")
    .select([
      "i.id",
      "i.plugin_id",
      "i.workspace_id",
      "i.scopes",
      "i.robot_user_id",
      "u.name",
      "u.email",
      "o.archivedAt as archived_at",
    ])
    .where("i.id", "=", claims.installationId)
    .where("i.plugin_id", "=", claims.pluginId)
    .where("i.uninstalled_at", "is", null)
    .where("i.scopes_version", "=", claims.scopesVersion)
    .executeTakeFirst();
  return row ?? null;
}

export interface DisabledNoticeRecipient {
  workspaceId: string;
  workspaceName: string;
  email: string;
}

/**
 * Who hears that an installation was turned off (012 R16): the workspaces' admins, robots left
 * out. One query.
 */
export async function workspaceAdminEmails(
  d1: D1Database,
  workspaceIds: readonly string[],
): Promise<DisabledNoticeRecipient[]> {
  if (workspaceIds.length === 0) return [];
  const rows = await getDb(d1)
    .k.selectFrom("member as m")
    .innerJoin("user as u", "u.id", "m.userId")
    .innerJoin("organization as o", "o.id", "m.organizationId")
    .select(["o.id as workspaceId", "o.name as workspaceName", "u.email"])
    .where("m.organizationId", "in", [...new Set(workspaceIds)])
    .where("m.role", "=", "admin")
    .where("u.robot", "=", 0)
    // Deactivated people get no email (as in notification-delivery).
    .where("u.banned", "=", 0)
    .execute();
  return rows;
}

/** How many of `projectIds` are live projects in the workspace (012 R3). One query. */
export async function countLiveProjects(
  d1: D1Database,
  scope: WorkspaceScope,
  projectIds: readonly string[],
): Promise<number> {
  const row = await getDb(d1)
    .k.selectFrom("project")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("workspace_id", "=", scope.workspaceId)
    .where("id", "in", [...projectIds])
    .where("archived_at", "is", null)
    .executeTakeFirst();
  return Number(row?.n ?? 0);
}
