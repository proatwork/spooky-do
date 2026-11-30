/**
 * Plugins (feature 011 contracts/http-api.md): what the deployment offers and what this
 * workspace installed; install, settings, scope approval and uninstall (US1); the delivery log
 * and replay (US3); and plugin storage, open to plugin tokens only (US4).
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { PluginManifest } from "@ppm/plugin-kit";
import {
  PLUGIN_SCOPES,
  PLUGIN_STORAGE_MAX_KEY_LENGTH,
  PLUGIN_STORAGE_MAX_VALUE_LENGTH,
} from "@ppm/shared";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { workspaceAccess } from "../permissions/workspace-access";
import { PLUGIN_REGISTRY, pluginBinding, registeredPlugin } from "../plugins/registry";
import {
  applySettings,
  publicSettings,
  type SettingsInput,
  type StoredSettings,
} from "../plugins/settings";
import { wakePlugins } from "../ports/jobs";
import { decodeAuditCursor } from "../repositories/audit";
import {
  listPluginDeliveries,
  replayDelivery,
  replayFailed,
} from "../repositories/plugin-deliveries";
import {
  deleteStorageValue,
  getStorageValue,
  listStorageKeys,
  putStorageValue,
} from "../repositories/plugin-storage";
import {
  getInstallation,
  type InstallationRecord,
  installPlugin,
  listInstallations,
  uninstallPlugin,
  updateInstallation,
} from "../repositories/plugins";

const scopeSchema = z.enum(PLUGIN_SCOPES);
const utf8 = new TextEncoder();
const utf8Length = (text: string) => utf8.encode(text).length;

const FieldSchema = z
  .object({
    key: z.string(),
    label: z.string(),
    type: z.enum(["text", "url", "secret", "select", "boolean"]),
    required: z.boolean(),
    options: z.array(z.string()).optional(),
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
    available: z.boolean(),
  })
  .openapi("Plugin");

const settingValue = z.union([z.string(), z.boolean()]);

const InstallationSchema = z
  .object({
    id: z.string(),
    pluginId: z.string(),
    robot: z.object({ userId: z.string(), name: z.string() }),
    scopes: z.array(scopeSchema),
    pendingScopes: z.array(scopeSchema),
    settings: z.record(z.string(), z.union([settingValue, z.object({ set: z.boolean() })])),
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
    nextAttemptAt: z.number().nullable(),
    lastStatus: z.number().nullable(),
    lastAnswer: z.string().nullable(),
    createdAt: z.number(),
    updatedAt: z.number(),
  })
  .openapi("PluginDelivery");

const settingsInput = z.record(z.string(), settingValue.nullable());

const workspaceParams = z.object({ id: z.string() });
const pluginParams = z.object({ id: z.string(), pluginId: z.string().max(64) });
const deliveryParams = pluginParams.extend({ deliveryId: z.string().max(64) });
const storageKey = z.string().min(1).max(PLUGIN_STORAGE_MAX_KEY_LENGTH);

function pluginView(manifest: PluginManifest, env: object) {
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    events: manifest.events,
    scopes: manifest.scopes,
    settings: manifest.settings,
    schedules: manifest.schedules,
    outboundHosts: manifest.outboundHosts,
    available: pluginBinding(env, manifest.id) !== null,
  };
}

function installationView(i: InstallationRecord) {
  const manifest = registeredPlugin(i.pluginId)?.manifest;
  return {
    id: i.id,
    pluginId: i.pluginId,
    robot: i.robot,
    scopes: i.scopes,
    // FR-005: what a newer manifest asks for and an admin hasn't approved yet.
    pendingScopes: (manifest?.scopes ?? []).filter((s) => !i.scopes.includes(s)),
    settings: publicSettings(manifest, i.settings),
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
      content: { "application/json": { schema: z.object({ settings: settingsInput }) } },
      required: true,
    },
  },
  responses: {
    201: jsonContent(z.object({ installation: InstallationSchema }), "Created"),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/api/workspaces/{id}/plugins/{pluginId}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: pluginParams,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            settings: settingsInput.optional(),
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
  path: "/api/workspaces/{id}/plugins/{pluginId}",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: pluginParams },
  responses: { 204: { description: "Uninstalled" }, ...errorResponses(401, 403, 404, 409) },
});

const deliveriesRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/plugins/{pluginId}/deliveries",
  middleware: [requireSession, workspaceAccess("admin")] as const,
  request: {
    params: pluginParams,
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

const replayRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/plugins/{pluginId}/deliveries/{deliveryId}/replay",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: deliveryParams },
  responses: {
    200: jsonContent(z.object({ delivery: PluginDeliverySchema })),
    ...errorResponses(401, 403, 404, 409),
  },
});

const replayFailedRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/plugins/{pluginId}/deliveries/replay-failed",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: { params: pluginParams },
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

export const pluginRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const installations = await listInstallations(c.env.DB, c.var.scope);
    return c.json(
      {
        plugins: PLUGIN_REGISTRY.map((p) => pluginView(p.manifest, c.env)),
        installations: installations.map(installationView),
      },
      200,
    );
  })
  .openapi(installRoute, async (c) => {
    const { pluginId } = c.req.valid("param");
    const manifest = requireRegistered(pluginId);
    if (!pluginBinding(c.env, pluginId)) throw new AppError("PLUGIN_UNAVAILABLE");
    const settings = await applySettings(
      manifest,
      {},
      c.req.valid("json").settings as SettingsInput,
      c.var.config.secretsKey,
    );
    const installation = await installPlugin(c.env.DB, c.var.scope, {
      pluginId,
      name: manifest.name,
      version: manifest.version,
      scopes: manifest.scopes,
      settings,
      baseUrl: originOf(c.req.url),
    });
    if (!installation) throw new AppError("ALREADY_INSTALLED");
    return c.json({ installation: installationView(installation) }, 201);
  })
  .openapi(updateRoute, async (c) => {
    const { pluginId } = c.req.valid("param");
    const body = c.req.valid("json");
    const current = await getInstallation(c.env.DB, c.var.scope, pluginId);
    if (!current) throw new AppError("NOT_FOUND");
    const manifest = registeredPlugin(pluginId)?.manifest;
    if (!manifest) throw new AppError("PLUGIN_UNAVAILABLE");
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
      baseUrl: originOf(c.req.url),
    });
    if (!installation) throw new AppError("NOT_FOUND");
    return c.json({ installation: installationView(installation) }, 200);
  })
  .openapi(uninstallRoute, async (c) => {
    const current = await getInstallation(c.env.DB, c.var.scope, c.req.valid("param").pluginId);
    if (!current) throw new AppError("NOT_FOUND");
    await uninstallPlugin(c.env.DB, c.var.scope, current);
    return c.body(null, 204);
  })
  .openapi(deliveriesRoute, async (c) => {
    const { pluginId } = c.req.valid("param");
    const { status, cursor } = c.req.valid("query");
    const parsed = cursor ? decodeAuditCursor(cursor) : null;
    return c.json(
      await listPluginDeliveries(c.env.DB, c.var.scope, pluginId, { status, cursor: parsed }),
      200,
    );
  })
  .openapi(replayRoute, async (c) => {
    const { pluginId, deliveryId } = c.req.valid("param");
    const result = await replayDelivery(c.env.DB, c.var.scope, pluginId, deliveryId);
    if (!result.ok) throw new AppError(result.reason === "not_failed" ? "NOT_FAILED" : "NOT_FOUND");
    await wakePlugins(c.env.PLUGIN_QUEUE);
    return c.json({ delivery: result.delivery }, 200);
  })
  .openapi(replayFailedRoute, async (c) => {
    const queued = await replayFailed(c.env.DB, c.var.scope, c.req.valid("param").pluginId);
    if (queued > 0) await wakePlugins(c.env.PLUGIN_QUEUE);
    return c.json({ queued }, 200);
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
