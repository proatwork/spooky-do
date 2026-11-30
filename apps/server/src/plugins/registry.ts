/**
 * The deployment's plugins (feature 011 research R1): each one's manifest and the service binding
 * that reaches its Worker. A test keeps this list and `wrangler.jsonc` in step both ways. A plugin
 * whose binding is missing from the environment is "unavailable" (spec Edge Cases).
 */
import type { PluginManifest } from "@ppm/plugin-kit";
import sample from "@ppm/plugin-sample/manifest";
import {
  PLUGIN_DEFAULT_QUERY_BUDGET,
  PLUGIN_DEFAULT_TIMEOUT_MS,
  PLUGIN_MAX_QUERY_BUDGET,
  PLUGIN_MAX_TIMEOUT_MS,
} from "@ppm/shared";
import { unverifiedPluginId } from "./token";

export interface RegisteredPlugin {
  /** The service binding in apps/server/wrangler.jsonc. */
  binding: string;
  manifest: PluginManifest;
}

export const PLUGIN_REGISTRY: readonly RegisteredPlugin[] = [
  { binding: "PLUGIN_SAMPLE", manifest: sample },
];

export function registeredPlugin(pluginId: string): RegisteredPlugin | undefined {
  return PLUGIN_REGISTRY.find((p) => p.manifest.id === pluginId);
}

/** The plugin's Worker, or null when the deployment no longer binds it. */
export function pluginBinding(env: object, pluginId: string): Fetcher | null {
  const entry = registeredPlugin(pluginId);
  if (!entry) return null;
  const binding = (env as Record<string, unknown>)[entry.binding];
  return binding && typeof (binding as Fetcher).fetch === "function" ? (binding as Fetcher) : null;
}

/** A plugin's per-call timeout, within the core's maximum (spec Clarifications "Limits"). */
export function timeoutFor(pluginId: string): number {
  const asked = registeredPlugin(pluginId)?.manifest.limits?.timeoutMs ?? PLUGIN_DEFAULT_TIMEOUT_MS;
  return Math.min(asked, PLUGIN_MAX_TIMEOUT_MS);
}

/**
 * The query budget for a request carrying this token. The token isn't verified yet (that's the
 * request's first query); a forged one gets the default and is refused right after.
 */
export function queryBudgetFor(token: string): number {
  const pluginId = unverifiedPluginId(token);
  const asked =
    (pluginId && registeredPlugin(pluginId)?.manifest.limits?.queryBudget) ||
    PLUGIN_DEFAULT_QUERY_BUDGET;
  return Math.min(asked, PLUGIN_MAX_QUERY_BUDGET);
}
