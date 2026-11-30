/**
 * Plugins in the web app (feature 011 contracts/http-api.md "Plugins"): what the deployment
 * offers and what this workspace installed (User Story 1), and each installation's delivery log
 * (User Story 3).
 */
import { PLUGIN_SCOPE_KEYS, type PluginScope, type Translate } from "@ppm/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "./api";
import { formatList } from "./format";

type PluginsEndpoint = (typeof api.api.workspaces)[":id"]["plugins"];
type PluginEndpoint = PluginsEndpoint[":pluginId"];

export type PluginsList = InferResponseType<PluginsEndpoint["$get"], 200>;
export type Plugin = PluginsList["plugins"][number];
export type Installation = PluginsList["installations"][number];
export type SettingField = Plugin["settings"][number];
export type DeliveryPage = InferResponseType<PluginEndpoint["deliveries"]["$get"], 200>;
export type PluginDelivery = DeliveryPage["items"][number];
export type DeliveryStatus = PluginDelivery["status"];
export type DeliveryFilter = "all" | DeliveryStatus;

/** What an admin sends: a value per field; `null` clears an optional one. */
export type SettingsInput = Record<string, string | boolean | null>;

export const pluginKeys = {
  all: (workspaceId: string) => ["plugins", workspaceId] as const,
  deliveries: (workspaceId: string, pluginId: string, filter: DeliveryFilter) =>
    ["plugins", workspaceId, pluginId, "deliveries", filter] as const,
};

export const pluginsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: pluginKeys.all(workspaceId),
    queryFn: () =>
      unwrap<PluginsList>(api.api.workspaces[":id"].plugins.$get({ param: { id: workspaceId } })),
  });

const pluginParam = (workspaceId: string, pluginId: string) => ({ id: workspaceId, pluginId });

export function installPlugin(workspaceId: string, pluginId: string, settings: SettingsInput) {
  return unwrap<{ installation: Installation }>(
    api.api.workspaces[":id"].plugins[":pluginId"].$post({
      param: pluginParam(workspaceId, pluginId),
      json: { settings },
    }),
  );
}

export function updatePlugin(
  workspaceId: string,
  pluginId: string,
  body: { settings?: SettingsInput; approveScopes?: boolean },
) {
  return unwrap<{ installation: Installation }>(
    api.api.workspaces[":id"].plugins[":pluginId"].$patch({
      param: pluginParam(workspaceId, pluginId),
      json: body,
    }),
  );
}

export function uninstallPlugin(workspaceId: string, pluginId: string) {
  return unwrap<void>(
    api.api.workspaces[":id"].plugins[":pluginId"].$delete({
      param: pluginParam(workspaceId, pluginId),
    }),
  );
}

/** Newest first, `status` filtered, "Load more" by cursor (User Story 3). */
export const pluginDeliveriesQuery = (
  workspaceId: string,
  pluginId: string,
  filter: DeliveryFilter,
) =>
  infiniteQueryOptions({
    queryKey: pluginKeys.deliveries(workspaceId, pluginId, filter),
    queryFn: ({ pageParam }) =>
      unwrap<DeliveryPage>(
        api.api.workspaces[":id"].plugins[":pluginId"].deliveries.$get({
          param: pluginParam(workspaceId, pluginId),
          query: {
            ...(filter === "all" ? {} : { status: filter }),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

export function replayDelivery(workspaceId: string, pluginId: string, deliveryId: string) {
  return unwrap<{ delivery: PluginDelivery }>(
    api.api.workspaces[":id"].plugins[":pluginId"].deliveries[":deliveryId"].replay.$post({
      param: { ...pluginParam(workspaceId, pluginId), deliveryId },
    }),
  );
}

export function replayFailedDeliveries(workspaceId: string, pluginId: string) {
  return unwrap<{ queued: number }>(
    api.api.workspaces[":id"].plugins[":pluginId"].deliveries["replay-failed"].$post({
      param: pluginParam(workspaceId, pluginId),
    }),
  );
}

/**
 * A scope as words ("Read tasks"), never its code (GLOSSARY "Scope"). The keys come from the
 * shared map, so the typed `t` can't check them; `plugins.scopes.*` holds every one.
 */
export function useScopeWords() {
  const { t } = useTranslation();
  const translate = t as unknown as Translate;
  const word = (scope: PluginScope) => translate(PLUGIN_SCOPE_KEYS[scope]);
  return { word, list: (scopes: readonly PluginScope[]) => formatList(scopes.map(word)) };
}

// The settings form (spec User Story 1; FR-004): built from the manifest's fields.

/** A form's values by key: text for text, url, secret and select fields; on/off for booleans. */
export type SettingsValues = Record<string, string | boolean>;

/** A secret as the API shows it: only whether it's set (FR-004). */
export function isSecretState(value: unknown): value is { set: boolean } {
  return typeof value === "object" && value !== null && "set" in value;
}

/** Whether a secret field already holds a value on this installation. */
export function secretIsSet(installation: Installation | undefined, key: string): boolean {
  const value = installation?.settings[key];
  return isSecretState(value) && value.set;
}

/** The form's starting values: the installation's, or empty. Secrets always start empty. */
export function initialSettings(
  fields: readonly SettingField[],
  installation?: Installation,
): SettingsValues {
  const values: SettingsValues = {};
  for (const field of fields) {
    const current = installation?.settings[field.key];
    if (field.type === "boolean") values[field.key] = current === true;
    else values[field.key] = typeof current === "string" ? current : "";
  }
  return values;
}

const isBlank = (value: string | boolean | undefined) =>
  value === undefined || (typeof value === "string" && value.trim() === "");

/** The keys of required fields left empty; a secret already saved counts as filled. */
export function missingRequired(
  fields: readonly SettingField[],
  values: SettingsValues,
  installation?: Installation,
): string[] {
  return fields
    .filter((f) => f.required && f.type !== "boolean")
    .filter((f) => isBlank(values[f.key]))
    .filter((f) => !(f.type === "secret" && secretIsSet(installation, f.key)))
    .map((f) => f.key);
}

/**
 * What to send. Installing sends every filled field. Changing sends only what changed: a field
 * left out keeps its value, an emptied one is `null`. A secret is sent only when one was typed;
 * a saved one can be replaced, not cleared (it's write-only).
 */
export function settingsBody(
  fields: readonly SettingField[],
  values: SettingsValues,
  installation?: Installation,
): SettingsInput {
  const before = installation ? initialSettings(fields, installation) : null;
  const body: SettingsInput = {};
  for (const field of fields) {
    const raw = values[field.key];
    if (raw === undefined) continue;
    if (field.type === "secret") {
      // Sent as typed: a token's spaces may matter. Blank means "keep the saved one".
      if (typeof raw === "string" && raw.trim() !== "") body[field.key] = raw;
      continue;
    }
    const value = typeof raw === "string" ? raw.trim() : raw;
    // A switch never saved (e.g. a field a newer version added) is sent even when untouched.
    const unsaved = field.type === "boolean" && installation?.settings[field.key] === undefined;
    if (!before) {
      if (value !== "") body[field.key] = value;
    } else if (value !== before[field.key] || unsaved) {
      body[field.key] = value === "" ? null : value;
    }
  }
  return body;
}
