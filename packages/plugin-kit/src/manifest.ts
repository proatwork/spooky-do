/**
 * The plugin manifest (feature 011 research R2): what a plugin declares. The core validates every
 * registered manifest with `manifestSchema`, and the generated reference renders it with
 * `z.toJSONSchema`, so every field carries a description.
 */
import {
  type CatalogEventName,
  EVENT_CATALOG,
  FIRED_EVENT_NAMES,
  isValidCron,
  PLUGIN_DEFAULT_QUERY_BUDGET,
  PLUGIN_DEFAULT_TIMEOUT_MS,
  PLUGIN_MAX_QUERY_BUDGET,
  PLUGIN_MAX_TIMEOUT_MS,
  PLUGIN_RATE_LIMIT_PER_MINUTE,
  PLUGIN_SCOPES,
} from "@ppm/shared";
import { z } from "zod";

/** Plugin IDs: lowercase, starting with a letter (research R2). */
export const PLUGIN_ID_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
/** Semantic version: MAJOR.MINOR.PATCH with optional pre-release and build parts. */
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** Setting keys: identifiers, so plugins read them as `settings.myKey`. */
const SETTING_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
/** A bare hostname: lowercase labels, no scheme, port, path or wildcard. */
const HOSTNAME_PATTERN =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const NAME_MAX_LENGTH = 60;
const DESCRIPTION_MAX_LENGTH = 500;
const LABEL_MAX_LENGTH = 80;

export const SETTING_TYPES = ["text", "url", "secret", "select", "boolean"] as const;
export type SettingType = (typeof SETTING_TYPES)[number];

/** Adds an issue for every value that appears more than once. */
function unique<T>(values: readonly T[], what: string, ctx: z.RefinementCtx, path: string): void {
  const seen = new Set<T>();
  for (const [i, v] of values.entries()) {
    if (seen.has(v)) {
      ctx.addIssue({ code: "custom", message: `Duplicate ${what}: ${String(v)}`, path: [path, i] });
    }
    seen.add(v);
  }
}

const eventSubscriptionSchema = z
  .strictObject({
    name: z
      .enum(FIRED_EVENT_NAMES as [CatalogEventName, ...CatalogEventName[]])
      .describe("A catalog event that fires. Reserved events can't be subscribed to yet."),
    version: z.int().positive().describe("The catalog version of the event."),
  })
  .refine((e) => EVENT_CATALOG.some((c) => c.name === e.name && c.version === e.version), {
    message: "The event catalog has no such event version.",
    path: ["version"],
  })
  .describe("One event subscription.");

const settingFieldSchema = z
  .strictObject({
    key: z
      .string()
      .regex(SETTING_KEY_PATTERN)
      .describe("The key the value arrives under in `settings`. Letters, digits and _."),
    label: z.string().min(1).max(LABEL_MAX_LENGTH).describe("The label on the settings form."),
    type: z
      .enum(SETTING_TYPES)
      .describe(
        "`secret` values are encrypted at rest and never shown again; `boolean` arrives as true or false, the rest as strings.",
      ),
    required: z.boolean().describe("Whether the form refuses to save without a value."),
    options: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe("The choices of a `select` field. Required for `select`, not allowed otherwise."),
  })
  .superRefine((field, ctx) => {
    if (field.type === "select" && !field.options) {
      ctx.addIssue({ code: "custom", message: "A select field needs options.", path: ["options"] });
    }
    if (field.type !== "select" && field.options) {
      ctx.addIssue({
        code: "custom",
        message: "Only select fields have options.",
        path: ["options"],
      });
    }
    if (field.options) unique(field.options, "option", ctx, "options");
  })
  .describe("One field of the settings form an admin fills in when installing.");

const limitsSchema = z
  .strictObject({
    timeoutMs: z
      .int()
      .positive()
      .max(PLUGIN_MAX_TIMEOUT_MS)
      .optional()
      .describe(
        `How long the core waits for each call to the plugin, in ms. Default ${PLUGIN_DEFAULT_TIMEOUT_MS}, at most ${PLUGIN_MAX_TIMEOUT_MS}.`,
      ),
    queryBudget: z
      .int()
      .positive()
      .max(PLUGIN_MAX_QUERY_BUDGET)
      .optional()
      .describe(
        `Database queries one API request by the plugin may run. Default ${PLUGIN_DEFAULT_QUERY_BUDGET}, at most ${PLUGIN_MAX_QUERY_BUDGET}.`,
      ),
  })
  .describe(
    `Per-plugin limits, within the core's maximums. The API rate limit isn't set here: it's fixed at ${PLUGIN_RATE_LIMIT_PER_MINUTE} requests a minute per installation by the core's rate-limit binding.`,
  );

export const manifestSchema = z
  .strictObject({
    id: z
      .string()
      .regex(PLUGIN_ID_PATTERN)
      .describe("Stable ID: lowercase letters, digits and hyphens, starting with a letter."),
    name: z.string().min(1).max(NAME_MAX_LENGTH).describe("The name people see."),
    version: z.string().regex(SEMVER_PATTERN).describe("The plugin's semantic version."),
    description: z
      .string()
      .min(1)
      .max(DESCRIPTION_MAX_LENGTH)
      .describe("One or two sentences for the install dialog."),
    events: z
      .array(eventSubscriptionSchema)
      .describe("The catalog events the plugin receives at `POST /events`."),
    scopes: z
      .array(z.enum(PLUGIN_SCOPES))
      .describe("What the plugin's token may do. Ask for the fewest that work."),
    settings: z.array(settingFieldSchema).describe("The settings form. Empty for none."),
    schedules: z
      .array(
        z.string().refine(isValidCron, {
          message: "Not a valid five-field cron expression.",
        }),
      )
      .describe(
        "Cron expressions in UTC, run at `POST /scheduled`. Five fields (minute, hour, day of month, month, day of week) with `*`, numbers, lists, ranges and steps; no names. Day of week is 0–6 from Sunday (7 is Sunday too).",
      ),
    outboundHosts: z
      .array(z.string().regex(HOSTNAME_PATTERN))
      .describe(
        "Every external hostname the plugin calls, without scheme or port. Reviewed; AI model providers aren't allowed.",
      ),
    limits: limitsSchema.optional(),
  })
  .superRefine((m, ctx) => {
    unique(
      m.events.map((e) => e.name),
      "event",
      ctx,
      "events",
    );
    unique(m.scopes, "scope", ctx, "scopes");
    unique(
      m.settings.map((s) => s.key),
      "setting key",
      ctx,
      "settings",
    );
    unique(m.schedules, "schedule", ctx, "schedules");
    unique(m.outboundHosts, "host", ctx, "outboundHosts");
  })
  .describe("A plugin's manifest (`src/manifest.ts`, built with `definePlugin`).");

export type PluginManifestInput = z.input<typeof manifestSchema>;
export type PluginManifest = z.output<typeof manifestSchema>;
export type SettingField = z.output<typeof settingFieldSchema>;
export type EventSubscription = z.output<typeof eventSubscriptionSchema>;

/** Validates a manifest and returns it typed; throws a readable error when it's invalid. */
export function definePlugin(manifest: PluginManifestInput): PluginManifest {
  const result = manifestSchema.safeParse(manifest);
  if (!result.success) {
    const id = typeof manifest?.id === "string" ? manifest.id : "?";
    throw new Error(`Invalid plugin manifest "${id}":\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
