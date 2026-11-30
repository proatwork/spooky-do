/**
 * Plugins in the web app (feature 011 contracts/http-api.md "Plugins"; feature 012): what the
 * deployment offers and what this workspace installed (User Story 1), one installation's
 * settings, filters, on/off, regenerated secrets and test events, and its delivery log (User
 * Story 3). Webhooks are installations of the multi-instance `webhooks` plugin.
 */
import {
  ANY_OUTBOUND_HOST,
  PLUGIN_SCOPE_KEYS,
  type PluginScope,
  type Translate,
} from "@ppm/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "./api";
import { formatList } from "./format";

type PluginsEndpoint = (typeof api.api.workspaces)[":id"]["plugins"];
type InstallationEndpoint = (typeof api.api.workspaces)[":id"]["installations"][":installationId"];

export type PluginsList = InferResponseType<PluginsEndpoint["$get"], 200>;
export type Plugin = PluginsList["plugins"][number];
export type Installation = PluginsList["installations"][number];
export type SettingField = Plugin["settings"][number];
export type DeliveryPage = InferResponseType<InstallationEndpoint["deliveries"]["$get"], 200>;
export type PluginDelivery = DeliveryPage["items"][number];
export type DeliveryStatus = PluginDelivery["status"];
export type DeliveryFilter = "all" | DeliveryStatus;
export type DisabledReason = NonNullable<Installation["disabledReason"]>;
/** The outbound host meaning "the addresses admins enter" (012 R7). */
export const ANY_HOST = ANY_OUTBOUND_HOST;
/** Generated secrets, shown once (012 R6). */
export type GeneratedSecrets = Record<string, string>;

/** What an admin sends: a value per field; `null` clears an optional one. */
export type SettingsInput = Record<string, string | boolean | null>;

/** A multi-instance installation's name, events and projects (012 FR-001, FR-003). */
export interface InstallationFilters {
  name?: string;
  events?: string[] | null;
  projectIds?: string[] | null;
}

export const pluginKeys = {
  all: (workspaceId: string) => ["plugins", workspaceId] as const,
  deliveries: (workspaceId: string, installationId: string, filter: DeliveryFilter) =>
    ["plugins", workspaceId, installationId, "deliveries", filter] as const,
};

export const pluginsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: pluginKeys.all(workspaceId),
    queryFn: () =>
      unwrap<PluginsList>(api.api.workspaces[":id"].plugins.$get({ param: { id: workspaceId } })),
  });

const installationParam = (workspaceId: string, installationId: string) => ({
  id: workspaceId,
  installationId,
});
const installationApi = () => api.api.workspaces[":id"].installations[":installationId"];

export function installPlugin(
  workspaceId: string,
  pluginId: string,
  body: { settings: SettingsInput } & InstallationFilters,
) {
  return unwrap<{ installation: Installation; secrets: GeneratedSecrets }>(
    api.api.workspaces[":id"].plugins[":pluginId"].$post({
      param: { id: workspaceId, pluginId },
      json: body,
    }),
  );
}

export function updateInstallation(
  workspaceId: string,
  installationId: string,
  body: { settings?: SettingsInput; approveScopes?: boolean } & InstallationFilters,
) {
  return unwrap<{ installation: Installation }>(
    installationApi().$patch({ param: installationParam(workspaceId, installationId), json: body }),
  );
}

export function uninstallPlugin(workspaceId: string, installationId: string) {
  return unwrap<void>(
    installationApi().$delete({ param: installationParam(workspaceId, installationId) }),
  );
}

/** Turns an installation off or on (012 FR-006). */
export function setInstallationEnabled(
  workspaceId: string,
  installationId: string,
  enabled: boolean,
) {
  const param = installationParam(workspaceId, installationId);
  return unwrap<{ installation: Installation }>(
    enabled
      ? installationApi().enable.$post({ param })
      : installationApi().disable.$post({ param }),
  );
}

/** Replaces a generated secret; the new value comes back once (012 R6). */
export function regenerateSecret(workspaceId: string, installationId: string, key: string) {
  return unwrap<{ installation: Installation; secrets: GeneratedSecrets }>(
    installationApi().settings[":key"].regenerate.$post({
      param: { ...installationParam(workspaceId, installationId), key },
    }),
  );
}

/** Sends one of the installation's events as a test; resolves once it was tried (012 R9). */
export function sendTestEvent(workspaceId: string, installationId: string, event: string) {
  return unwrap<{ delivery: PluginDelivery }>(
    installationApi().test.$post({
      param: installationParam(workspaceId, installationId),
      json: { event },
    }),
  );
}

/** Newest first, `status` filtered, "Load more" by cursor (User Story 3). */
export const pluginDeliveriesQuery = (
  workspaceId: string,
  installationId: string,
  filter: DeliveryFilter,
) =>
  infiniteQueryOptions({
    queryKey: pluginKeys.deliveries(workspaceId, installationId, filter),
    queryFn: ({ pageParam }) =>
      unwrap<DeliveryPage>(
        installationApi().deliveries.$get({
          param: installationParam(workspaceId, installationId),
          query: {
            ...(filter === "all" ? {} : { status: filter }),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

export function redeliverDelivery(workspaceId: string, installationId: string, deliveryId: string) {
  return unwrap<{ delivery: PluginDelivery }>(
    installationApi().deliveries[":deliveryId"].redeliver.$post({
      param: { ...installationParam(workspaceId, installationId), deliveryId },
    }),
  );
}

export function redeliverFailedDeliveries(workspaceId: string, installationId: string) {
  return unwrap<{ queued: number }>(
    installationApi().deliveries["redeliver-failed"].$post({
      param: installationParam(workspaceId, installationId),
    }),
  );
}

/** The fields an admin fills in: generated ones are made by the core (012 R6). */
export function editableFields(fields: readonly SettingField[]): SettingField[] {
  return fields.filter((f) => !f.generated);
}

/** The webhook events' names in words (spec Communication "Events"); others as their name. */
const EVENT_KEYS: Record<string, string> = {
  "project.created": "plugins.eventNames.projectCreated",
  "task.created": "plugins.eventNames.taskCreated",
  "comment.created": "plugins.eventNames.commentCreated",
  "task.priority_changed": "plugins.eventNames.priorityChanged",
  "task.status_changed": "plugins.eventNames.statusChanged",
};

export function useEventWords() {
  const { t } = useTranslation();
  const translate = t as unknown as Translate;
  return (name: string) => (EVENT_KEYS[name] ? translate(EVENT_KEYS[name]) : name);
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

/**
 * A plugin's answer as words: plugins answer JSON (`{ ok, note }` or `{ ok: false, error }`), so
 * the note or error is what to show; anything else is shown as it came.
 */
export function answerText(answer: string | null): string | null {
  if (!answer) return null;
  try {
    const body = JSON.parse(answer) as { note?: unknown; error?: unknown };
    if (typeof body.note === "string") return body.note;
    if (typeof body.error === "string") return body.error;
  } catch {
    // Not JSON, or cut off at 500 characters.
  }
  return answer;
}
