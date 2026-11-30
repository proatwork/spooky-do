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
  "events:read",
] as const;
export type PluginScope = (typeof PLUGIN_SCOPES)[number];

/** Each delivery's and run's token lasts this long (spec FR-011). */
export const PLUGIN_TOKEN_TTL_MS = 15 * 60_000;
/**
 * Waits between attempts (011 FR-008, 012 FR-004): the nth retry waits the nth delay. The standard
 * policy uses the first four (5 attempts over about an hour); the extended one all seven (8
 * attempts over about 24 hours). Each delivery row carries its own `max_attempts`.
 */
export const PLUGIN_RETRY_DELAYS_S = [60, 300, 900, 2400, 7200, 21_600, 54_000] as const;
export const PLUGIN_RETRY_POLICIES = ["standard", "extended"] as const;
export type PluginRetryPolicy = (typeof PLUGIN_RETRY_POLICIES)[number];
export const PLUGIN_MAX_ATTEMPTS_BY_POLICY: Record<PluginRetryPolicy, number> = {
  standard: 5,
  extended: 8,
};
/** The most attempts any policy makes. */
export const PLUGIN_MAX_ATTEMPTS = PLUGIN_MAX_ATTEMPTS_BY_POLICY.extended;
/** An installation is disabled when this many deliveries in a row end failed (012 FR-005). */
export const PLUGIN_AUTO_DISABLE_AFTER = 5;
/** Why an installation is disabled (012 data-model.md). */
export const PLUGIN_DISABLED_REASONS = ["failures", "creator_left", "admin"] as const;
export type PluginDisabledReason = (typeof PLUGIN_DISABLED_REASONS)[number];
/** The most installations of one plugin a manifest may allow per workspace (012 R1). */
export const PLUGIN_INSTANCES_MAX = 50;
/** An installation's name (012 FR-001). */
export const INSTALLATION_NAME_MAX_LENGTH = 60;
/** Generated secret settings: random bytes and prefix (012 R6). */
export const GENERATED_SECRET_BYTES = 32;
export const GENERATED_SECRET_PREFIX = "whsec_";
/** The outbound host a manifest lists for "the addresses admins enter" (012 R7). */
export const ANY_OUTBOUND_HOST = "*";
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
  "events:read": "plugins.scopes.eventsRead",
};
