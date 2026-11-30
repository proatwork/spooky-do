/**
 * Plugin installations (feature 011 data-model.md `plugin_installation`, research R3, R9).
 * Installing creates the plugin's robot user and member in one batch with the installation and
 * its audit entry; uninstalling removes the member and storage, fails pending deliveries and
 * keeps the robot user so past changes stay attributed.
 */
import type { PluginScope } from "@ppm/shared";
import { newId } from "../lib/ids";
import { clock } from "../ports/clock";
import { auditInsert, auditWhenChanged } from "./audit";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";

/** The robot's email: never deliverable, never a sign-in (research R3). */
export const ROBOT_EMAIL_DOMAIN = "plugins.invalid";
/** What the log says about deliveries still pending when their plugin was uninstalled. */
export const UNINSTALLED_ANSWER = "Uninstalled before delivery.";

export interface InstallationRecord {
  id: string;
  pluginId: string;
  robot: { userId: string; name: string };
  scopes: PluginScope[];
  scopesVersion: number;
  settings: Record<string, string | boolean>;
  baseUrl: string;
  installedAt: number;
  installedBy: string;
  failed: number;
}

interface InstallationRow {
  id: string;
  plugin_id: string;
  robot_user_id: string;
  robot_name: string;
  scopes: string;
  scopes_version: number;
  settings: string;
  base_url: string;
  installed_at: number;
  installed_by: string;
  failed: number;
}

function toRecord(r: InstallationRow): InstallationRecord {
  return {
    id: r.id,
    pluginId: r.plugin_id,
    robot: { userId: r.robot_user_id, name: r.robot_name },
    scopes: JSON.parse(r.scopes) as PluginScope[],
    scopesVersion: r.scopes_version,
    settings: JSON.parse(r.settings) as Record<string, string | boolean>,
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
      "i.robot_user_id",
      "u.name as robot_name",
      "i.scopes",
      "i.scopes_version",
      "i.settings",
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
    .execute()) as InstallationRow[];
  return rows.map(toRecord);
}

/** One live installation of a plugin in the workspace, or null. One query. */
export async function getInstallation(
  d1: D1Database,
  scope: WorkspaceScope,
  pluginId: string,
): Promise<InstallationRecord | null> {
  const row = (await installationsQuery(d1, scope.workspaceId)
    .where("i.plugin_id", "=", pluginId)
    .executeTakeFirst()) as InstallationRow | undefined;
  return row ? toRecord(row) : null;
}

function isLiveInstallationConflict(error: unknown): boolean {
  return String(error).includes("plugin_installation.workspace_id, plugin_installation.plugin_id");
}

/**
 * Installs a plugin: robot user (digests off), member, installation and audit entry in one batch
 * (FR-003). Returns null when the plugin is already installed here. One query.
 */
export async function installPlugin(
  d1: D1Database,
  scope: WorkspaceScope,
  input: {
    pluginId: string;
    name: string;
    version: string;
    scopes: readonly PluginScope[];
    settings: Record<string, string | boolean>;
    baseUrl: string;
  },
): Promise<InstallationRecord | null> {
  const db = getDb(d1);
  const now = clock().now();
  const iso = new Date(now).toISOString();
  const id = newId();
  const robotId = newId();
  // Emails are stored lowercase (0001's CHECK).
  const email = `${id.toLowerCase()}@${ROBOT_EMAIL_DOMAIN}`;
  try {
    await db.batch([
      db.k.insertInto("user").values({
        id: robotId,
        name: input.name,
        email,
        emailVerified: 0,
        robot: 1,
        digestFrequency: "off",
        createdAt: iso,
        updatedAt: iso,
      }),
      db.k.insertInto("member").values({
        id: newId(),
        organizationId: scope.workspaceId,
        userId: robotId,
        role: "member",
        createdAt: iso,
      }),
      db.k.insertInto("plugin_installation").values({
        id,
        workspace_id: scope.workspaceId,
        plugin_id: input.pluginId,
        robot_user_id: robotId,
        scopes: JSON.stringify(input.scopes),
        scopes_version: 1,
        settings: JSON.stringify(input.settings),
        base_url: input.baseUrl,
        installed_by: scope.actor.userId,
        installed_at: now,
        updated_at: now,
      }),
      auditInsert(d1, {
        action: "plugin.installed",
        actor: scope.actor,
        target: { type: "plugin", id, snapshot: { pluginId: input.pluginId, name: input.name } },
        workspaceId: scope.workspaceId,
        details: { version: input.version, scopes: input.scopes },
      }),
    ]);
  } catch (error) {
    if (isLiveInstallationConflict(error)) return null;
    throw error;
  }
  return {
    id,
    pluginId: input.pluginId,
    robot: { userId: robotId, name: input.name },
    scopes: [...input.scopes],
    scopesVersion: 1,
    settings: input.settings,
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

/**
 * Changes settings and/or approves the manifest's current scopes (FR-004, FR-005). Approving
 * bumps `scopes_version`, so tokens minted before stop working. One query.
 */
export async function updateInstallation(
  d1: D1Database,
  scope: WorkspaceScope,
  current: InstallationRecord,
  change: {
    settings?: Record<string, string | boolean>;
    approveScopes?: readonly PluginScope[];
    baseUrl: string;
  },
): Promise<InstallationRecord | null> {
  const db = getDb(d1);
  const now = clock().now();
  const target = {
    type: "plugin" as const,
    id: current.id,
    snapshot: { pluginId: current.pluginId, name: current.robot.name },
  };
  const scopesVersion = current.scopesVersion + (change.approveScopes ? 1 : 0);
  const [updated] = await db.batch([
    // Only the columns this change touches, so a concurrent change to the others isn't undone.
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
        base_url: change.baseUrl,
        updated_at: now,
      }))
      .where("id", "=", current.id)
      .where("uninstalled_at", "is", null),
    ...(change.settings
      ? [
          auditWhenChanged(d1, {
            action: "plugin.settings_changed",
            actor: scope.actor,
            target,
            workspaceId: scope.workspaceId,
            // Keys only: values may be secrets.
            details: { keys: changedKeys(current.settings, change.settings) },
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
    scopesVersion,
    baseUrl: change.baseUrl,
  };
}

/**
 * Uninstalls (FR-003): the installation ends, so its tokens stop at once; its member and storage
 * go; pending deliveries are failed so none is sent. The robot user and the delivery history
 * stay. One query.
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
      target: {
        type: "plugin",
        id: current.id,
        snapshot: { pluginId: current.pluginId, name: current.robot.name },
      },
      workspaceId: scope.workspaceId,
    }),
    db.k
      .deleteFrom("member")
      .where("organizationId", "=", scope.workspaceId)
      .where("userId", "=", current.robot.userId),
    db.k.deleteFrom("plugin_storage").where("installation_id", "=", current.id),
    db.k
      .updateTable("plugin_delivery")
      .set({ status: "failed", last_answer: UNINSTALLED_ANSWER, updated_at: now })
      .where("installation_id", "=", current.id)
      .where("status", "=", "pending"),
    db.k
      .updateTable("plugin_run")
      .set({ status: "failed" })
      .where("installation_id", "=", current.id)
      .where("status", "=", "pending"),
  ]);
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
