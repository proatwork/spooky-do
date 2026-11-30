/**
 * The generated plugin reference (constitution V; feature 011 research R11, FR-016, FR-017):
 * `docs/plugins/REFERENCE.md` and `docs/plugins/schemas/*.json`, rendered from the catalog, the
 * manifest and protocol schemas, the scope map and the limits. `pnpm plugins:docs` writes them;
 * the test that renders them fails on drift in CI.
 */
import {
  eventsRequestSchema,
  manifestSchema,
  PLUGIN_PATHS,
  scheduledRequestSchema,
} from "@ppm/plugin-kit";
import {
  examplePayload,
  WEBHOOK_COMMENT_MAX_CHARS,
  WEBHOOK_HEADERS,
  WEBHOOK_USER_AGENT,
  webhookPayloadSchema,
} from "@ppm/plugin-webhooks/payload";
import {
  ANY_OUTBOUND_HOST,
  ERROR_STATUS,
  EVENT_CATALOG,
  eventDetailsSchema,
  PLUGIN_AUTO_DISABLE_AFTER,
  PLUGIN_DEFAULT_QUERY_BUDGET,
  PLUGIN_DEFAULT_TIMEOUT_MS,
  PLUGIN_DELIVERY_RETENTION_MS,
  PLUGIN_EVENT_MAX_BYTES,
  PLUGIN_MAX_ATTEMPTS_BY_POLICY,
  PLUGIN_MAX_QUERY_BUDGET,
  PLUGIN_MAX_TIMEOUT_MS,
  PLUGIN_RATE_LIMIT_PER_MINUTE,
  PLUGIN_RETRY_DELAYS_S,
  PLUGIN_SCOPES,
  PLUGIN_STORAGE_MAX_BYTES,
  PLUGIN_STORAGE_MAX_KEY_LENGTH,
  PLUGIN_STORAGE_MAX_KEYS,
  PLUGIN_STORAGE_MAX_VALUE_LENGTH,
  PLUGIN_TOKEN_TTL_MS,
  pluginEventSchema,
} from "@ppm/shared";
import { z } from "zod";
import { PLUGIN_ROUTE_SCOPES } from "./scopes";

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;
const SECONDS_PER_MINUTE = 60;

/** Constitution V's extension points, and which this version of the core builds. */
export const EXTENSION_POINTS = [
  {
    n: 1,
    name: "Event subscriptions",
    status: "built",
    how: "`events` in the manifest; `POST /events`",
  },
  {
    n: 2,
    name: "Scheduled tasks",
    status: "built",
    how: "`schedules` in the manifest; `POST /scheduled`",
  },
  {
    n: 3,
    name: "Inbound webhooks",
    status: "planned",
    how: "Not available yet. Built with the first plugin that needs it.",
  },
  {
    n: 4,
    name: "Actions",
    status: "planned",
    how: "Not available yet. Built with the first plugin that needs it.",
  },
  {
    n: 5,
    name: "Settings",
    status: "built",
    how: "`settings` in the manifest; values arrive with every call",
  },
  { n: 6, name: "Plugin storage", status: "built", how: "`storage` scope; `/api/plugin/storage`" },
  {
    n: 7,
    name: "Task decorations",
    status: "planned",
    how: "Not available yet. Built with the first plugin that needs it.",
  },
  {
    n: 8,
    name: "Outbound hosts",
    status: "built",
    how: `\`outboundHosts\` in the manifest; checked in review. \`${ANY_OUTBOUND_HOST}\` for the addresses admins enter`,
  },
] as const;

/** Error codes a plugin can meet on its own calls (contracts/http-api.md). */
const PLUGIN_ERRORS = [
  [
    "UNAUTHENTICATED",
    "The token expired, was tampered with, or the plugin was uninstalled or its scopes changed.",
  ],
  ["FORBIDDEN", "The token's scopes don't open this operation, or it's closed to plugins."],
  ["NOT_FOUND", "Not in the installation's workspace, or doesn't exist."],
  [
    "RATE_LIMITED",
    `More than ${PLUGIN_RATE_LIMIT_PER_MINUTE} calls in a minute from this installation.`,
  ],
  ["QUERY_BUDGET_EXCEEDED", "The request needed more database queries than the plugin's budget."],
  ["WORKSPACE_ARCHIVED", "The workspace is archived: reads work, writes don't."],
  ["STORAGE_FULL", "The installation's storage quota is used up."],
  ["UNSAFE_URL", "Not raised to plugins: admins get it when a `url` setting fails the SSRF guard."],
  ["VALIDATION_FAILED", "The request body or parameters aren't valid."],
] as const;

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
}

const code = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** Events whose key has one more part: one event per person (research R7). */
const PER_PERSON = new Set(["task.assigned", "task.unassigned"]);

/** What an event is about: a task or a project; reserved events without either aren't defined yet. */
function subjectKind(entry: (typeof EVENT_CATALOG)[number]): "task" | "project" | null {
  const example = entry.example as { taskId?: string; projectId?: string };
  if (entry.name.startsWith("project.") || entry.name === "workflow.updated") return "project";
  if (example.taskId) return "task";
  return example.projectId ? "project" : null;
}

function envelopeExample(entry: (typeof EVENT_CATALOG)[number]) {
  const example = entry.example as { taskId?: string; userId?: string };
  const kind = subjectKind(entry) ?? "project";
  const subject =
    kind === "task"
      ? { type: "task", id: example.taskId ?? "t1", ref: "ONB-12" }
      : { type: "project", id: "p1", ref: "ONB" };
  return {
    id: `ce1:${entry.name}${PER_PERSON.has(entry.name) ? `:${example.userId ?? "u2"}` : ""}`,
    name: entry.name,
    version: entry.version,
    occurredAt: 1_767_225_600_000,
    sequence: 7,
    workspaceId: "w1",
    projectId: "p1",
    subject,
    actor: { userId: "u1", via: "app" },
    data: entry.example,
  };
}

/** The JSON Schemas, by file name under docs/plugins/schemas/. */
export function referenceSchemas(): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {
    "manifest.json": jsonSchema(manifestSchema),
    "event.json": jsonSchema(pluginEventSchema),
    "events-request.json": jsonSchema(eventsRequestSchema),
    "scheduled-request.json": jsonSchema(scheduledRequestSchema),
    "event-details.json": jsonSchema(eventDetailsSchema),
    "webhook-payload.json": jsonSchema(webhookPayloadSchema),
  };
  for (const entry of EVENT_CATALOG) {
    out[`events/${entry.name}.v${entry.version}.json`] = jsonSchema(entry.data);
  }
  return out;
}

function operationsByScope(): Map<string, string[]> {
  const out = new Map<string, string[]>(PLUGIN_SCOPES.map((s) => [s, []]));
  for (const [route, scope] of Object.entries(PLUGIN_ROUTE_SCOPES)) {
    if (scope) out.get(scope)?.push(route);
  }
  for (const routes of out.values()) routes.sort();
  return out;
}

/** docs/plugins/REFERENCE.md. */
export function renderReference(): string {
  const lines: string[] = [];
  const push = (...l: string[]) => lines.push(...l);
  push(
    "# Plugin reference",
    "",
    "<!-- Generated by `pnpm plugins:docs` from apps/server/src/plugins/reference.ts. Don't edit by hand. -->",
    "",
    "The contract between the core and plugins (constitution V). Read [GUIDE.md](./GUIDE.md) first;",
    "this file lists the exact names, shapes and limits. JSON Schemas are in [schemas/](./schemas/).",
    "",
    "## Extension points",
    "",
    "| # | Extension point | Status | How |",
    "|---|---|---|---|",
    ...EXTENSION_POINTS.map((p) => `| ${p.n} | ${p.name} | ${p.status} | ${p.how} |`),
    "",
    "Planned extension points don't exist yet: no manifest field or API turns them on.",
    "",
    "## Manifest",
    "",
    "Built with `definePlugin()` from `@ppm/plugin-kit` in the plugin's `src/manifest.ts`. Schema:",
    "[schemas/manifest.json](./schemas/manifest.json).",
    "",
    "| Field | Meaning |",
    "|---|---|",
  );
  const manifest = jsonSchema(manifestSchema) as {
    properties: Record<string, { description?: string }>;
    required?: string[];
  };
  for (const [field, def] of Object.entries(manifest.properties)) {
    const required = manifest.required?.includes(field) ? "" : " Optional.";
    push(`| \`${field}\` | ${cell(def.description ?? "")}${required} |`);
  }
  push(
    "",
    "## Protocol",
    "",
    "The core calls the plugin's Worker through its service binding with `POST` and a JSON body.",
    "A 2xx answer acknowledges; anything else, an exception or the timeout is a failure. The first",
    "500 characters of the answer are kept in the delivery log.",
    "",
    `### \`POST ${PLUGIN_PATHS.events}\``,
    "",
    "One event for one installation. Schema: [schemas/events-request.json](./schemas/events-request.json).",
    "",
    code({
      delivery: { id: "d1", attempt: 1 },
      installation: { id: "inst1", workspaceId: "w1", robotUserId: "u9" },
      event: envelopeExample(
        EVENT_CATALOG.find((e) => e.name === "task.completed") ?? EVENT_CATALOG[0],
      ),
      settings: { greeting: "Hello" },
      api: { baseUrl: "https://pm.example.com", token: "ppm_pl.…" },
    }),
    "",
    `### \`POST ${PLUGIN_PATHS.scheduled}\``,
    "",
    "One scheduled run for one installation. Schema: [schemas/scheduled-request.json](./schemas/scheduled-request.json).",
    "",
    code({
      run: { id: "r1", cron: "0 6 * * *", scheduledTime: 1_767_247_200_000 },
      installation: { id: "inst1", workspaceId: "w1", robotUserId: "u9" },
      settings: {},
      api: { baseUrl: "https://pm.example.com", token: "ppm_pl.…" },
    }),
    "",
    "### Calling the API",
    "",
    `Call \`{api.baseUrl}/api/…\` with \`Authorization: Bearer {api.token}\`. The token is valid for`,
    `${PLUGIN_TOKEN_TTL_MS / MS_PER_MINUTE} minutes, for this installation's workspace and approved scopes only. Don't store it.`,
    'Every change made with it is attributed to the plugin\'s own member, `via: "plugin"`.',
    "",
    "### Event details",
    "",
    "`GET /api/plugin/events/{event.id}` with the `events:read` scope gives the names, one English",
    "sentence and a link for an event this installation was sent, in one call. Fields the token's",
    "other scopes don't cover are `null`: the task needs `tasks:read`, the comment text",
    "`comments:read`. Schema: [schemas/event-details.json](./schemas/event-details.json).",
    "",
    "## Delivery guarantees",
    "",
    "- **At least once.** The same event can arrive more than once; `event.id` is its idempotency key",
    "  and stays the same across retries and replays.",
    "- **Idempotency key:** `{change id}:{event name}`, plus `:{userId}` for `task.assigned` and",
    "  `task.unassigned` (one event per person).",
    "- **Order:** not guaranteed. `sequence` grows per subject (task or project): ignore an event",
    "  whose `sequence` is lower than one you've already handled for that subject. Events derived",
    "  from the same change share its `sequence`.",
    `- **Retries:** the nth retry waits ${PLUGIN_RETRY_DELAYS_S.map((s) => `${s / SECONDS_PER_MINUTE}`).join(", ")} minutes. With`,
    `  \`delivery.retries: "standard"\` (the default) the delivery fails after attempt ${PLUGIN_MAX_ATTEMPTS_BY_POLICY.standard}; with`,
    `  \`"extended"\` after attempt ${PLUGIN_MAX_ATTEMPTS_BY_POLICY.extended} (about 24 hours). Admins can redeliver any finished delivery from the log.`,
    `- **Auto-disable:** an installation is turned off when ${PLUGIN_AUTO_DISABLE_AFTER} deliveries in a row end failed. It then`,
    "  gets nothing until an admin turns it back on; deliveries waiting for a retry fail with",
    "  `Disabled`. Test events and failures the core caused (uninstalled, archived, unavailable)",
    "  don't count.",
    "- **Test events:** an admin can send any of an installation's events as a test:",
    "  `delivery.test` is true, the event is the catalog example (its IDs don't exist), and it's",
    "  tried once.",
    "- **Notes:** an `onEvent` handler may return `{ note }`; the answer carries it to the log.",
    `- **Size:** an event is at most ${PLUGIN_EVENT_MAX_BYTES / 1024} KB. It carries IDs and the names of changed fields;`,
    "  read the rest through the API.",
    `- **Log:** deliveries are kept ${PLUGIN_DELIVERY_RETENTION_MS / MS_PER_DAY} days.`,
    "- **Your own changes** raise events too, with `actor.userId` equal to `installation.robotUserId`.",
    "- **Reading the subject:** `subject.ref` is what API paths take (`/tasks/{ref}`, `/projects/{key}`).",
    "  It's `null` when the subject no longer exists by the time the event is sent.",
    "- **Uninstalled plugins** get nothing more: pending deliveries fail at once. **Archived",
    "  workspaces'** deliveries wait, unsent, and go out if the workspace is restored within the log's",
    "  retention. A plugin **missing from the deployment** is retried like any failure and logged as",
    "  unavailable.",
    "",
    "## Event catalog",
    "",
    "Every event has the envelope in [schemas/event.json](./schemas/event.json); `data` differs per event.",
    "Reserved events are documented but never sent, and can't be subscribed to yet.",
    "",
    "| Event | Version | Status | Scopes to act on it |",
    "|---|---|---|---|",
    ...EVENT_CATALOG.map(
      (e) =>
        `| [\`${e.name}\`](#${e.name.replaceAll(".", "")}) | ${e.version} | ${e.status} | ${e.scopes.map((s) => `\`${s}\``).join(", ")} |`,
    ),
    "",
  );
  for (const entry of EVENT_CATALOG) {
    push(
      `### ${entry.name}`,
      "",
      `- **Version:** ${entry.version}`,
      `- **Status:** ${entry.status}`,
      `- **Trigger:** ${entry.trigger}`,
      `- **Fired by:** ${entry.firedBy}`,
      `- **Idempotency key:** \`{change id}:${entry.name}${PER_PERSON.has(entry.name) ? ":{userId}" : ""}\``,
      subjectKind(entry) === null
        ? "- **Subject and sequence:** defined when the event starts firing."
        : `- **Sequence:** the ${subjectKind(entry) === "project" ? "project's" : "task's"} sequence at the change.`,
      `- **Scopes to act on it:** ${entry.scopes.map((s) => `\`${s}\``).join(", ")}`,
      `- **\`data\` schema:** [schemas/events/${entry.name}.v${entry.version}.json](./schemas/events/${entry.name}.v${entry.version}.json)`,
      "",
      code(envelopeExample(entry)),
      "",
    );
  }
  push(
    "## Webhook payload",
    "",
    "What the built-in webhooks plugin POSTs to each receiver (constitution XIV). Schema:",
    "[schemas/webhook-payload.json](./schemas/webhook-payload.json). Receivers: see",
    "[docs/webhooks.md](../webhooks.md).",
    "",
    "| Header | Value |",
    "|---|---|",
    "| `content-type` | `application/json` |",
    `| \`user-agent\` | \`${WEBHOOK_USER_AGENT}\` |`,
    `| \`${WEBHOOK_HEADERS.signature}\` | \`t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the signing secret>\` |`,
    `| \`${WEBHOOK_HEADERS.event}\` | The event name |`,
    `| \`${WEBHOOK_HEADERS.eventId}\` | The event ID, the same on every attempt |`,
    `| \`${WEBHOOK_HEADERS.test}\` | \`1\` on test events only |`,
    "",
    `Comment bodies are cut at ${WEBHOOK_COMMENT_MAX_CHARS} characters. Payloads never carry file contents.`,
    "",
    code(examplePayload),
    "",
    "## Scopes",
    "",
    "A plugin's token opens only the operations of the scopes an admin approved. Every other",
    "operation is refused with `FORBIDDEN`, and admin and settings operations are never open to",
    "plugins.",
    "",
    "| Scope | Operations |",
    "|---|---|",
    ...[...operationsByScope()].map(
      ([scope, routes]) => `| \`${scope}\` | ${routes.map((r) => `\`${r}\``).join("<br>")} |`,
    ),
    "",
    "## Limits",
    "",
    "| Limit | Value |",
    "|---|---|",
    `| Timeout per call | default ${PLUGIN_DEFAULT_TIMEOUT_MS / 1000} s, at most ${PLUGIN_MAX_TIMEOUT_MS / 1000} s (\`limits.timeoutMs\`) |`,
    `| API calls | ${PLUGIN_RATE_LIMIT_PER_MINUTE} a minute per installation |`,
    `| Database queries per API request | default ${PLUGIN_DEFAULT_QUERY_BUDGET}, at most ${PLUGIN_MAX_QUERY_BUDGET} (\`limits.queryBudget\`) |`,
    `| Storage | ${PLUGIN_STORAGE_MAX_BYTES / 1024 / 1024} MB and ${PLUGIN_STORAGE_MAX_KEYS} keys per installation; keys up to ${PLUGIN_STORAGE_MAX_KEY_LENGTH} characters, values up to ${PLUGIN_STORAGE_MAX_VALUE_LENGTH / 1024} KB |`,
    `| Token lifetime | ${PLUGIN_TOKEN_TTL_MS / MS_PER_MINUTE} minutes |`,
    "",
    "## Errors",
    "",
    "Errors are `{ code, message, details? }`.",
    "",
    "| Code | Status | When |",
    "|---|---|---|",
    ...PLUGIN_ERRORS.map(([c, when]) => `| \`${c}\` | ${ERROR_STATUS[c]} | ${when} |`),
    "",
  );
  return lines.join("\n");
}
