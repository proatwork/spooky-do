/**
 * Plugins (feature 011 data-model.md "Shared constants"; constitution IV). The core enforces these
 * limits; a plugin's manifest may only ask for less.
 */

/** What a plugin token can be granted (research R5). */
export const PLUGIN_SCOPES = [
  "projects:read",
  "tasks:read",
  "tasks:write",
  "comments:read",
  "comments:write",
  "labels:read",
  "labels:write",
  "members:read",
  "storage",
] as const;
export type PluginScope = (typeof PLUGIN_SCOPES)[number];

/** Each delivery's and run's token lasts this long (spec FR-011). */
export const PLUGIN_TOKEN_TTL_MS = 15 * 60_000;
/** Waits between attempts, and attempts in all (spec FR-008). */
export const PLUGIN_RETRY_DELAYS_S = [60, 300, 900, 2400] as const;
export const PLUGIN_MAX_ATTEMPTS = 5;
/** Per-call timeout (spec Clarifications "Limits"). */
export const PLUGIN_DEFAULT_TIMEOUT_MS = 10_000;
export const PLUGIN_MAX_TIMEOUT_MS = 30_000;
/**
 * API calls per minute per installation: the `PLUGIN_RATE_LIMITER` binding's limit in
 * apps/server/wrangler.jsonc (a test keeps them equal). Bindings are fixed per deployment, so a
 * manifest can't change it (research R6).
 */
export const PLUGIN_RATE_LIMIT_PER_MINUTE = 60;
/** D1 queries per plugin API request. */
export const PLUGIN_DEFAULT_QUERY_BUDGET = 6;
export const PLUGIN_MAX_QUERY_BUDGET = 10;
/** Plugin storage per installation (spec FR-014). */
export const PLUGIN_STORAGE_MAX_BYTES = 1_048_576;
export const PLUGIN_STORAGE_MAX_KEYS = 1000;
export const PLUGIN_STORAGE_MAX_KEY_LENGTH = 200;
export const PLUGIN_STORAGE_MAX_VALUE_LENGTH = 65_536;
/** Delivery log entries are deleted this long after they were written (spec FR-010). */
export const PLUGIN_DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60_000;
/** "Replay all failed" queues at most this many at once. */
export const PLUGIN_REPLAY_BATCH = 500;
/** An event as sent is at most this large (spec FR-007). */
export const PLUGIN_EVENT_MAX_BYTES = 65_536;
/** Deliveries one worker message handles, and calls in flight per installation. */
export const PLUGIN_DELIVERY_CLAIM = 50;
export const PLUGIN_CALLS_IN_FLIGHT = 10;
/** What a plugin's answer keeps in the log. */
export const PLUGIN_ANSWER_MAX_LENGTH = 500;

/** The words for each scope, for the install dialog (spec Communication "Permissions"). */
export const PLUGIN_SCOPE_KEYS: Record<PluginScope, string> = {
  "projects:read": "plugins.scopes.projectsRead",
  "tasks:read": "plugins.scopes.tasksRead",
  "tasks:write": "plugins.scopes.tasksWrite",
  "comments:read": "plugins.scopes.commentsRead",
  "comments:write": "plugins.scopes.commentsWrite",
  "labels:read": "plugins.scopes.labelsRead",
  "labels:write": "plugins.scopes.labelsWrite",
  "members:read": "plugins.scopes.membersRead",
  storage: "plugins.scopes.storage",
};
