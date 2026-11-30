/**
 * Plugins (feature 011 contracts/http-api.md; feature 012 contracts/http-api.md): what the
 * deployment offers and what this workspace installed; install (US1); one installation's
 * settings, name, filters, scope approval, disable/enable, regenerated secrets, test events and
 * removal (012 R15); its delivery log and redelivery (US3); event details and plugin storage,
 * open to plugin tokens only (US4).
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { PluginManifest } from "@ppm/plugin-kit";
import {
  EVENT_CATALOG,
  eventDetailsSchema,
  INSTALLATION_NAME_MAX_LENGTH,
  PLUGIN_DISABLED_REASONS,
  PLUGIN_RETRY_POLICIES,
  PLUGIN_SCOPES,
  PLUGIN_STORAGE_MAX_KEY_LENGTH,
  PLUGIN_STORAGE_MAX_VALUE_LENGTH,
  type PluginEvent,
} from "@ppm/shared";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { deliverOne } from "../jobs/plugins";
import { workspaceAccess } from "../permissions/workspace-access";
import { eventDetails } from "../plugins/event-details";
import {
  instancesMax,
  PLUGIN_REGISTRY,
  pluginBinding,
  registeredPlugin,
} from "../plugins/registry";
import {
  applySettings,
  generateSecret,
  generateSecrets,
  publicSettings,
  type SettingsInput,
  type StoredSettings,
} from "../plugins/settings";
import { clock } from "../ports/clock";
import { wakePlugins } from "../ports/jobs";
import { decodeAuditCursor } from "../repositories/audit";
import { eventRows } from "../repositories/event-details";
import {
  listPluginDeliveries,
  recordTestDelivery,
  redeliverDelivery,
  redeliverFailed,
} from "../repositories/plugin-deliveries";
import {
  deleteStorageValue,
  getStorageValue,
  listStorageKeys,
  putStorageValue,
} from "../repositories/plugin-storage";
import {
  countLiveProjects,
  disableInstallation,
  enableInstallation,
  getInstallation,
  type InstallationRecord,
  installPlugin,
  listInstallations,
  uninstallPlugin,
  updateInstallation,
} from "../repositories/plugins";
import { scopeRole, type WorkspaceScope } from "../repositories/scope";

const scopeSchema = z.enum(PLUGIN_SCOPES);
const utf8 = new TextEncoder();
const utf8Length = (text: string) => utf8.encode(text).length;
/** The most projects one installation can be limited to. */
const PROJECTS_MAX = 100;

const FieldSchema = z
  .object({
    key: z.string(),
    label: z.string(),
    type: z.enum(["text", "url", "secret", "select", "boolean"]),
    required: z.boolean(),
    options: z.array(z.string()).optional(),
    generated: z.boolean(),
  })
  .openapi("PluginSettingField");

const PluginSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    version: z.string(),
    description: z.string(),
    events: z.array(z.object({ name: z.string(), version: z.number() })),
    scopes: z.array(scopeSchema),
    settings: z.array(FieldSchema),
    schedules: z.array(z.string()),
    outboundHosts: z.array(z.string()),
    instances: z.object({ max: z.number(), itemName: z.string() }).nullable(),
    retries: z.enum(PLUGIN_RETRY_POLICIES),
    available: z.boolean(),
  })
  .openapi("Plugin");

const settingValue = z.union([z.string(), z.boolean()]);

const InstallationSchema = z
  .object({
    id: z.string(),
    pluginId: z.string(),
    name: z.string(),
    robot: z.object({ userId: z.string(), name: z.string() }),
    scopes: z.array(scopeSchema),
    pendingScopes: z.array(scopeSchema),
    settings: z.record(z.string(), z.union([settingValue, z.object({ set: z.boolean() })])),
    events: z.array(z.string()).nullable(),
    projectIds: z.array(z.string()).nullable(),
    status: z.enum(["active", "disabled"]),
    disabledReason: z.enum(PLUGIN_DISABLED_REASONS).nullable(),
    disabledAt: z.number().nullable(),
    consecutiveFailures: z.number(),
    installedAt: z.number(),
    installedBy: z.string(),
    counts: z.object({ failed: z.number() }),
  })
  .openapi("PluginInstallation");

const DeliveryStatusSchema = z.enum(["pending", "delivered", "failed"]);

const PluginDeliverySchema = z
  .object({
    id: z.string(),
    event: z.string(),
    eventVersion: z.number(),
    subjectId: z.string(),
    idempotencyKey: z.string(),
    status: DeliveryStatusSchema,
    attempts: z.number(),
    maxAttempts: z.number(),
    test: z.boolean(),
    nextAttemptAt: z.number().nullable(),
    lastStatus: z.number().nullable(),
    lastAnswer: z.string().nullable(),
    createdAt: z.number(),
    updatedAt: z.number(),
  })
  .openapi("PluginDelivery");

const settingsInput = z.record(z.string(), settingValue.nullable());
const nameInput = z.string().trim().min(1).max(INSTALLATION_NAME_MAX_LENGTH);
const eventsInput = z.array(z.string().max(64)).min(1).max(EVENT_CATALOG.length);
const projectIdsInput = z.array(z.string().max(64)).min(1).max(PROJECTS_MAX);
/** Generated secrets, shown once (012 R6). */
const SecretsSchema = z.record(z.string(), z.string());

const workspaceParams = z.object({ id: z.string() });
const pluginParams = z.object({ id: z.string(), pluginId: z.string().max(64) });
const installationParams = z.object({ id: z.string(), installationId: z.string().max(64) });
const deliveryParams = installationParams.extend({ deliveryId: z.string().max(64) });
const settingKeyParams = installationParams.extend({ key: z.string().max(64) });
const storageKey = z.string().min(1).max(PLUGIN_STORAGE_MAX_KEY_LENGTH);

function pluginView(manifest: PluginManifest, env: object) {
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    events: manifest.events,
    scopes: manifest.scopes,
    settings: manifest.settings.map((f) => ({ ...f, generated: f.generated === true })),
    schedules: manifest.schedules,
    outboundHosts: manifest.outboundHosts,
    instances: manifest.instances ?? null,
    retries: manifest.delivery?.retries ?? "standard",
    available: pluginBinding(env, manifest.id) !== null,
  };
}

function installationView(i: InstallationRecord, scope: WorkspaceScope) {
  const manifest = registeredPlugin(i.pluginId)?.manifest;
  return {
    id: i.id,
    pluginId: i.pluginId,
    name: i.name ?? manifest?.name ?? i.robot.name,
    robot: i.robot,
    scopes: i.scopes,
    // FR-005: what a newer manifest asks for and an admin hasn't approved yet.
    pendingScopes: (manifest?.scopes ?? []).filter((s) => !i.scopes.includes(s)),
    // 012 FR-019: addresses only for admins.
    settings: publicSettings(manifest, i.settings, { showUrls: scopeRole(scope) === "admin" }),
    events: i.events,
    projectIds: i.projectIds,
    status: i.disabledAt === null ? ("active" as const) : ("disabled" as const),
    disabledReason: i.disabledReason,
    disabledAt: i.disabledAt,
    consecutiveFailures: i.consecutiveFailures,
    installedAt: i.installedAt,
    installedBy: i.installedBy,
    counts: { failed: i.failed },
  };
}

/** The deployment's origin as this admin reaches it: plugins call the API there (R10). */
const originOf = (url: string) => new URL(url).origin;

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/plugins",
  middleware: [requireSession, workspaceAccess("viewer")] as const,
  request: { params: workspaceParams },
  responses: {
    200: jsonContent(
      z.object({ plugins: z.array(PluginSchema), installations: z.array(InstallationSchema) }),
    ),
    ...errorResponses(401, 404),
  },
});

const installRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/plugins/{pluginId}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: pluginParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            settings: settingsInput,
            name: nameInput.optional(),
            events: eventsInput.nullable().optional(),
            projectIds: projectIdsInput.nullable().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: jsonContent(
      z.object({ installation: InstallationSchema, secrets: SecretsSchema }),
      "Created",
    ),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/installations/{installationId}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: installationParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            settings: settingsInput.optional(),
            name: nameInput.optional(),
            events: eventsInput.nullable().optional(),
            projectIds: projectIdsInput.nullable().optional(),
            approveScopes: z.boolean().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ installation: InstallationSchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const uninstallRoute = createRoute({
  method: "delete",
  path: "/api/workspaces/{id}/installations/{installationId}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: installationParams },
  responses: { 204: { description: "Uninstalled" }, ...errorResponses(401, 403, 404, 409) },
});

const disableRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/installations/{installationId}/disable",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: installationParams },
  responses: {
    200: jsonContent(z.object({ installation: InstallationSchema })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const enableRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/installations/{installationId}/enable",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: installationParams },
  responses: {
    200: jsonContent(z.object({ installation: InstallationSchema })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const regenerateRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/installations/{installationId}/settings/{key}/regenerate",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: settingKeyParams },
  responses: {
    200: jsonContent(z.object({ installation: InstallationSchema, secrets: SecretsSchema })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const testRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/installations/{installationId}/test",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: installationParams,
    body: {
      content: { "application/json": { schema: z.object({ event: z.string().max(64) }) } },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ delivery: PluginDeliverySchema })),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const deliveriesRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/installations/{installationId}/deliveries",
  middleware: [requireSession, workspaceAccess("admin")] as const,
  request: {
    params: installationParams,
    query: z.object({
      status: DeliveryStatusSchema.optional(),
      cursor: z.string().max(512).optional(),
    }),
  },
  responses: {
    200: jsonContent(
      z.object({ items: z.array(PluginDeliverySchema), nextCursor: z.string().nullable() }),
    ),
    ...errorResponses(401, 403, 404, 422),
  },
});

const redeliverRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/installations/{installationId}/deliveries/{deliveryId}/redeliver",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: deliveryParams },
  responses: {
    200: jsonContent(z.object({ delivery: PluginDeliverySchema })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const redeliverFailedRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/installations/{installationId}/deliveries/redeliver-failed",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: installationParams },
  responses: {
    200: jsonContent(z.object({ queued: z.number() })),
    ...errorResponses(401, 403, 404, 409),
  },
});

/** Storage is a plugin's own: a person's session can't reach it (FR-014). */
const requirePlugin = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.principal.plugin) throw new AppError("FORBIDDEN");
  await next();
});

/** Archived workspaces are read-only for plugins (spec Edge Cases). */
function assertWritable(c: { var: AppEnv["Variables"] }) {
  if (c.var.principal.plugin?.workspaceArchived) throw new AppError("WORKSPACE_ARCHIVED");
}

const keyParams = z.object({ key: storageKey });

const eventDetailsRoute = createRoute({
  method: "get",
  path: "/api/plugin/events/{eventId}",
  middleware: [requireSession, requirePlugin] as const,
  request: { params: z.object({ eventId: z.string().min(1).max(200) }) },
  responses: {
    200: jsonContent(eventDetailsSchema),
    ...errorResponses(401, 403, 404, 429),
  },
});

const storageListRoute = createRoute({
  method: "get",
  path: "/api/plugin/storage",
  middleware: [requireSession, requirePlugin] as const,
  request: {
    query: z.object({
      prefix: z.string().max(PLUGIN_STORAGE_MAX_KEY_LENGTH).optional(),
      cursor: z.string().max(PLUGIN_STORAGE_MAX_KEY_LENGTH).optional(),
    }),
  },
  responses: {
    200: jsonContent(
      z.object({
        items: z.array(z.object({ key: z.string(), updatedAt: z.number() })),
        nextCursor: z.string().nullable(),
      }),
    ),
    ...errorResponses(401, 403, 422, 429),
  },
});

const storageGetRoute = createRoute({
  method: "get",
  path: "/api/plugin/storage/{key}",
  middleware: [requireSession, requirePlugin] as const,
  request: { params: keyParams },
  responses: {
    200: jsonContent(z.object({ key: z.string(), value: z.string() })),
    ...errorResponses(401, 403, 404, 422, 429),
  },
});

const storagePutRoute = createRoute({
  method: "put",
  path: "/api/plugin/storage/{key}",
  middleware: [requireSession, requirePlugin] as const,
  request: {
    params: keyParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            // Bytes, as the quota counts them (review finding).
            value: z
              .string()
              .refine((v) => utf8Length(v) <= PLUGIN_STORAGE_MAX_VALUE_LENGTH, "too large"),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ key: z.string() })),
    ...errorResponses(401, 403, 409, 422, 429),
  },
});

const storageDeleteRoute = createRoute({
  method: "delete",
  path: "/api/plugin/storage/{key}",
  middleware: [requireSession, requirePlugin] as const,
  request: { params: keyParams },
  responses: { 204: { description: "Deleted" }, ...errorResponses(401, 403, 409, 422, 429) },
});

function requireRegistered(pluginId: string): PluginManifest {
  const entry = registeredPlugin(pluginId);
  if (!entry) throw new AppError("NOT_FOUND");
  return entry.manifest;
}

/** The live installation in this workspace, or NOT_FOUND. */
async function requireInstallation(
  c: { env: Env; var: AppEnv["Variables"] },
  installationId: string,
): Promise<InstallationRecord> {
  const current = await getInstallation(c.env.DB, c.var.scope, installationId);
  if (!current) throw new AppError("NOT_FOUND");
  return current;
}

function invalid(path: string, message: string): AppError {
  return new AppError("VALIDATION_FAILED", { issues: [{ path, message }] });
}

/** Event and project selections, checked against the manifest and the workspace (012 R3). */
async function checkFilters(
  c: { env: Env; var: AppEnv["Variables"] },
  manifest: PluginManifest,
  body: { events?: string[] | null | undefined; projectIds?: string[] | null | undefined },
): Promise<void> {
  const offered = new Set(manifest.events.map((e) => e.name));
  if (body.events) {
    if (new Set(body.events).size !== body.events.length) throw invalid("events", "duplicate");
    if (body.events.some((e) => !offered.has(e as never))) throw invalid("events", "not offered");
  }
  if (body.projectIds) {
    const ids = [...new Set(body.projectIds)];
    if (ids.length !== body.projectIds.length) throw invalid("projectIds", "duplicate");
    if ((await countLiveProjects(c.env.DB, c.var.scope, ids)) !== ids.length) {
      throw invalid("projectIds", "unknown project");
    }
  }
}

/** A multi-instance plugin's installations need a name; others never have one (012 FR-001). */
function nameFor(manifest: PluginManifest, name: string | undefined): string | null {
  if (!manifest.instances) {
    if (name !== undefined) throw invalid("name", "this plugin is installed once");
    return null;
  }
  if (name === undefined) throw invalid("name", "required");
  return name;
}

/** The catalog example as a test event (012 R9). */
function testEvent(
  key: string,
  name: string,
  workspaceId: string,
  actorId: string,
): { event: PluginEvent; version: number; subjectId: string } {
  const entry = EVENT_CATALOG.find((e) => e.name === name) as (typeof EVENT_CATALOG)[number];
  const data = entry.example as Record<string, unknown>;
  const isProject = name.startsWith("project.");
  const subjectId = String((isProject ? data.projectId : data.taskId) ?? "");
  return {
    version: entry.version,
    subjectId,
    event: {
      id: key,
      name,
      version: entry.version,
      occurredAt: clock().now(),
      sequence: 0,
      workspaceId,
      projectId: null,
      subject: { type: isProject ? "project" : "task", id: subjectId, ref: null },
      actor: { userId: actorId, via: "app" },
      data,
    },
  };
}

export const pluginRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const installations = await listInstallations(c.env.DB, c.var.scope);
    return c.json(
      {
        plugins: PLUGIN_REGISTRY.map((p) => pluginView(p.manifest, c.env)),
        installations: installations.map((i) => installationView(i, c.var.scope)),
      },
      200,
    );
  })
  .openapi(installRoute, async (c) => {
    const { pluginId } = c.req.valid("param");
    const body = c.req.valid("json");
    const manifest = requireRegistered(pluginId);
    if (!pluginBinding(c.env, pluginId)) throw new AppError("PLUGIN_UNAVAILABLE");
    const name = nameFor(manifest, body.name);
    await checkFilters(c, manifest, body);
    const secrets = generateSecrets(manifest);
    const settings = await applySettings(
      manifest,
      {},
      body.settings as SettingsInput,
      c.var.config.secretsKey,
      secrets,
    );
    const max = instancesMax(manifest);
    const installation = await installPlugin(c.env.DB, c.var.scope, {
      pluginId,
      pluginName: manifest.name,
      version: manifest.version,
      scopes: manifest.scopes,
      settings,
      name,
      events: body.events ?? null,
      projectIds: body.projectIds ?? null,
      baseUrl: originOf(c.req.url),
      max,
    });
    if (!installation) {
      throw max > 1
        ? new AppError("INSTALLATION_LIMIT", { max })
        : new AppError("ALREADY_INSTALLED");
    }
    return c.json({ installation: installationView(installation, c.var.scope), secrets }, 201);
  })
  .openapi(updateRoute, async (c) => {
    const body = c.req.valid("json");
    const current = await requireInstallation(c, c.req.valid("param").installationId);
    const manifest = registeredPlugin(current.pluginId)?.manifest;
    if (!manifest) throw new AppError("PLUGIN_UNAVAILABLE");
    const name = body.name === undefined ? undefined : nameFor(manifest, body.name);
    await checkFilters(c, manifest, body);
    const settings: StoredSettings | undefined = body.settings
      ? await applySettings(
          manifest,
          current.settings,
          body.settings as SettingsInput,
          c.var.config.secretsKey,
        )
      : undefined;
    // Approving when nothing changed would only end every live token.
    const scopesDiffer =
      manifest.scopes.length !== current.scopes.length ||
      manifest.scopes.some((s) => !current.scopes.includes(s));
    const installation = await updateInstallation(c.env.DB, c.var.scope, current, {
      ...(settings ? { settings } : {}),
      ...(body.approveScopes && scopesDiffer ? { approveScopes: manifest.scopes } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(body.events !== undefined ? { events: body.events } : {}),
      ...(body.projectIds !== undefined ? { projectIds: body.projectIds } : {}),
      baseUrl: originOf(c.req.url),
    });
    if (!installation) throw new AppError("NOT_FOUND");
    return c.json({ installation: installationView(installation, c.var.scope) }, 200);
  })
  .openapi(uninstallRoute, async (c) => {
    const current = await requireInstallation(c, c.req.valid("param").installationId);
    await uninstallPlugin(c.env.DB, c.var.scope, current);
    return c.body(null, 204);
  })
  .openapi(disableRoute, async (c) => {
    const current = await requireInstallation(c, c.req.valid("param").installationId);
    const now = clock().now();
    const changed = await disableInstallation(c.env.DB, c.var.scope, current);
    const installation = changed
      ? { ...current, disabledAt: now, disabledReason: "admin" as const }
      : current;
    return c.json({ installation: installationView(installation, c.var.scope) }, 200);
  })
  .openapi(enableRoute, async (c) => {
    const current = await requireInstallation(c, c.req.valid("param").installationId);
    if (!pluginBinding(c.env, current.pluginId)) throw new AppError("PLUGIN_UNAVAILABLE");
    const changed = await enableInstallation(c.env.DB, c.var.scope, current);
    const installation = changed
      ? {
          ...current,
          disabledAt: null,
          disabledReason: null,
          consecutiveFailures: 0,
          installedBy:
            current.disabledReason === "creator_left"
              ? c.var.scope.actor.userId
              : current.installedBy,
        }
      : current;
    return c.json({ installation: installationView(installation, c.var.scope) }, 200);
  })
  .openapi(regenerateRoute, async (c) => {
    const { installationId, key } = c.req.valid("param");
    const current = await requireInstallation(c, installationId);
    const manifest = registeredPlugin(current.pluginId)?.manifest;
    if (!manifest) throw new AppError("PLUGIN_UNAVAILABLE");
    if (!manifest.settings.some((f) => f.key === key && f.generated)) {
      throw new AppError("NOT_FOUND");
    }
    const secrets = { [key]: generateSecret() };
    const settings = await applySettings(
      manifest,
      current.settings,
      {},
      c.var.config.secretsKey,
      secrets,
    );
    const installation = await updateInstallation(c.env.DB, c.var.scope, current, {
      settings,
      regenerated: key,
      baseUrl: originOf(c.req.url),
    });
    if (!installation) throw new AppError("NOT_FOUND");
    return c.json({ installation: installationView(installation, c.var.scope), secrets }, 200);
  })
  .openapi(testRoute, async (c) => {
    const current = await requireInstallation(c, c.req.valid("param").installationId);
    const manifest = registeredPlugin(current.pluginId)?.manifest;
    if (!manifest || !pluginBinding(c.env, current.pluginId)) {
      throw new AppError("PLUGIN_UNAVAILABLE");
    }
    const { event: name } = c.req.valid("json");
    const offered = current.events ?? manifest.events.map((e) => e.name);
    if (!offered.includes(name)) throw invalid("event", "not one of this installation's events");
    const id = crypto.randomUUID().replaceAll("-", "");
    const test = testEvent(`test:${id}`, name, c.var.scope.workspaceId, c.var.scope.actor.userId);
    const payload = JSON.stringify(test.event);
    // Tried first and recorded once with its outcome, so the budget holds: the installation is
    // in hand, and a test event needs no API read from the plugin.
    const outcome = await deliverOne(
      c.env,
      {
        id,
        installationId: current.id,
        event: name,
        payload,
        attempts: 1,
        maxAttempts: 1,
        test: true,
      },
      {
        id: current.id,
        pluginId: current.pluginId,
        workspaceId: c.var.scope.workspaceId,
        robotUserId: current.robot.userId,
        scopesVersion: current.scopesVersion,
        settings: JSON.stringify(current.settings),
        baseUrl: current.baseUrl,
        live: true,
        disabled: current.disabledAt !== null,
        workspaceArchived: false,
      },
    );
    const delivery = await recordTestDelivery(c.env.DB, c.var.scope, {
      id,
      installationId: current.id,
      event: name,
      version: test.version,
      subjectId: test.subjectId,
      payload,
      outcome,
    });
    return c.json({ delivery }, 200);
  })
  .openapi(deliveriesRoute, async (c) => {
    const { installationId } = c.req.valid("param");
    const { status, cursor } = c.req.valid("query");
    const parsed = cursor ? decodeAuditCursor(cursor) : null;
    return c.json(
      await listPluginDeliveries(c.env.DB, c.var.scope, installationId, {
        status,
        cursor: parsed,
      }),
      200,
    );
  })
  .openapi(redeliverRoute, async (c) => {
    const { installationId, deliveryId } = c.req.valid("param");
    // A disabled installation would only fail it again with "Disabled".
    if ((await requireInstallation(c, installationId)).disabledAt !== null) {
      throw new AppError("PLUGIN_DISABLED");
    }
    const result = await redeliverDelivery(c.env.DB, c.var.scope, installationId, deliveryId);
    if (!result.ok) {
      throw new AppError(result.reason === "not_finished" ? "NOT_FINISHED" : "NOT_FOUND");
    }
    await wakePlugins(c.env.PLUGIN_QUEUE);
    return c.json({ delivery: result.delivery }, 200);
  })
  .openapi(redeliverFailedRoute, async (c) => {
    const { installationId } = c.req.valid("param");
    if ((await requireInstallation(c, installationId)).disabledAt !== null) {
      throw new AppError("PLUGIN_DISABLED");
    }
    const queued = await redeliverFailed(c.env.DB, c.var.scope, installationId);
    if (queued > 0) await wakePlugins(c.env.PLUGIN_QUEUE);
    return c.json({ queued }, 200);
  })
  .openapi(eventDetailsRoute, async (c) => {
    const { eventId } = c.req.valid("param");
    const plugin = c.var.principal.plugin as NonNullable<
      AppEnv["Variables"]["principal"]["plugin"]
    >;
    const rows = await eventRows(c.env.DB, {
      workspaceId: plugin.workspaceId,
      installationId: plugin.installationId,
      eventId,
    });
    const details = rows && eventDetails(eventId, rows, plugin.scopes, originOf(c.req.url));
    if (!details) throw new AppError("NOT_FOUND");
    return c.json(details, 200);
  })
  .openapi(storageListRoute, async (c) => {
    const installationId = c.var.principal.plugin?.installationId as string;
    return c.json(await listStorageKeys(c.env.DB, installationId, c.req.valid("query")), 200);
  })
  .openapi(storageGetRoute, async (c) => {
    const { key } = c.req.valid("param");
    const installationId = c.var.principal.plugin?.installationId as string;
    const value = await getStorageValue(c.env.DB, installationId, key);
    if (value === null) throw new AppError("NOT_FOUND");
    return c.json({ key, value }, 200);
  })
  .openapi(storagePutRoute, async (c) => {
    assertWritable(c);
    const { key } = c.req.valid("param");
    const installationId = c.var.principal.plugin?.installationId as string;
    const stored = await putStorageValue(c.env.DB, installationId, key, c.req.valid("json").value);
    if (!stored) throw new AppError("STORAGE_FULL");
    return c.json({ key }, 200);
  })
  .openapi(storageDeleteRoute, async (c) => {
    assertWritable(c);
    const installationId = c.var.principal.plugin?.installationId as string;
    await deleteStorageValue(c.env.DB, installationId, c.req.valid("param").key);
    return c.body(null, 204);
  });
