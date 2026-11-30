import { PLUGIN_MAX_QUERY_BUDGET, PLUGIN_MAX_TIMEOUT_MS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiAccessSchema,
  definePlugin,
  eventsRequestSchema,
  manifestSchema,
  type PluginManifestInput,
  scheduledRequestSchema,
} from "../src/index";

const valid: PluginManifestInput = {
  id: "my-plugin",
  name: "My plugin",
  version: "1.2.3",
  description: "Does a thing.",
  events: [{ name: "task.completed", version: 1 }],
  scopes: ["tasks:read", "storage"],
  settings: [
    { key: "greeting", label: "Greeting", type: "text", required: false },
    { key: "mode", label: "Mode", type: "select", required: true, options: ["a", "b"] },
  ],
  schedules: ["0 6 * * *", "*/15 9-17 * * 1-5"],
  outboundHosts: ["hooks.example.com"],
  limits: { timeoutMs: 5000, queryBudget: 4 },
};

/** The issue paths of an invalid manifest, joined with dots. */
const issuePaths = (m: unknown) => {
  const r = manifestSchema.safeParse(m);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

const text = (key: string, extra: object = {}) => ({
  key,
  label: key,
  type: "text",
  required: false,
  ...extra,
});

describe("definePlugin", () => {
  it("returns a valid manifest", () => {
    expect(definePlugin(valid)).toEqual(valid);
  });

  it("accepts every setting type, empty limits and a pre-release version", () => {
    const manifest = {
      ...valid,
      version: "2.0.0-beta.1+build.5",
      settings: [
        { key: "a", label: "A", type: "url", required: true },
        { key: "b", label: "B", type: "secret", required: false },
        { key: "c", label: "C", type: "boolean", required: false },
      ],
      limits: {},
    } satisfies PluginManifestInput;
    expect(definePlugin(manifest)).toEqual(manifest);
  });

  it("accepts a manifest without limits", () => {
    const { limits: _limits, ...rest } = valid;
    expect(definePlugin(rest).limits).toBeUndefined();
  });

  it("throws a readable error naming the plugin and the field", () => {
    expect(() => definePlugin({ ...valid, version: "1.0" })).toThrow(/"my-plugin"[\s\S]*version/);
  });

  it("names the plugin '?' when the input has no usable id", () => {
    expect(() => definePlugin({ ...valid, id: 3 } as never)).toThrow(/manifest "\?"/);
  });
});

describe("manifestSchema", () => {
  it.each([
    ["an uppercase id", { id: "MyPlugin" }, /^id$/],
    ["a one-letter id", { id: "a" }, /^id$/],
    ["a 42-character id", { id: `a${"b".repeat(41)}` }, /^id$/],
    ["an id starting with a digit", { id: "1abc" }, /^id$/],
    ["a non-semver version", { version: "v1" }, /^version$/],
    ["an empty name", { name: "" }, /^name$/],
    ["a reserved event", { events: [{ name: "task.deleted", version: 1 }] }, /^events\.0\.name$/],
    ["an unknown event", { events: [{ name: "task.exploded", version: 1 }] }, /^events\.0\.name$/],
    [
      "an event version not in the catalog",
      { events: [{ name: "task.completed", version: 2 }] },
      /^events\.0\.version$/,
    ],
    [
      "a fractional event version",
      { events: [{ name: "task.completed", version: 1.5 }] },
      /^events\.0\.version$/,
    ],
    [
      "a duplicate event",
      {
        events: [
          { name: "task.completed", version: 1 },
          { name: "task.completed", version: 1 },
        ],
      },
      /^events\.1$/,
    ],
    ["an unknown scope", { scopes: ["tasks:delete"] }, /^scopes\.0$/],
    ["a duplicate scope", { scopes: ["storage", "storage"] }, /^scopes\.1$/],
    [
      "a select without options",
      { settings: [text("m", { type: "select" })] },
      /^settings\.0\.options$/,
    ],
    [
      "a select with no options",
      { settings: [text("m", { type: "select", options: [] })] },
      /^settings\.0\.options$/,
    ],
    [
      "a select with duplicate options",
      { settings: [text("m", { type: "select", options: ["a", "a"] })] },
      /^settings\.0\.options\.1$/,
    ],
    [
      "options on a text field",
      { settings: [text("m", { options: ["a"] })] },
      /^settings\.0\.options$/,
    ],
    ["duplicate setting keys", { settings: [text("m"), text("m")] }, /^settings\.1$/],
    ["a bad setting key", { settings: [text("my key")] }, /^settings\.0\.key$/],
    [
      "an unknown setting type",
      { settings: [text("m", { type: "number" })] },
      /^settings\.0\.type$/,
    ],
    ["a six-field cron", { schedules: ["0 0 6 * * *"] }, /^schedules\.0$/],
    ["an out-of-range cron", { schedules: ["60 * * * *"] }, /^schedules\.0$/],
    ["a named cron day", { schedules: ["0 6 * * MON"] }, /^schedules\.0$/],
    ["a duplicate schedule", { schedules: ["0 6 * * *", "0 6 * * *"] }, /^schedules\.1$/],
    ["a host with a scheme", { outboundHosts: ["https://example.com"] }, /^outboundHosts\.0$/],
    ["a host with a port", { outboundHosts: ["example.com:443"] }, /^outboundHosts\.0$/],
    ["a host with a path", { outboundHosts: ["example.com/hook"] }, /^outboundHosts\.0$/],
    ["a wildcard host", { outboundHosts: ["*.example.com"] }, /^outboundHosts\.0$/],
    ["an uppercase host", { outboundHosts: ["Example.com"] }, /^outboundHosts\.0$/],
    ["a single-label host", { outboundHosts: ["localhost"] }, /^outboundHosts\.0$/],
    ["a host with a trailing dot", { outboundHosts: ["example.com."] }, /^outboundHosts\.0$/],
    ["a duplicate host", { outboundHosts: ["a.com", "a.com"] }, /^outboundHosts\.1$/],
    [
      "a timeout over the maximum",
      { limits: { timeoutMs: PLUGIN_MAX_TIMEOUT_MS + 1 } },
      /^limits\.timeoutMs$/,
    ],
    ["a zero timeout", { limits: { timeoutMs: 0 } }, /^limits\.timeoutMs$/],
    ["a fractional timeout", { limits: { timeoutMs: 1.5 } }, /^limits\.timeoutMs$/],
    [
      "a query budget over the maximum",
      { limits: { queryBudget: PLUGIN_MAX_QUERY_BUDGET + 1 } },
      /^limits\.queryBudget$/,
    ],
    ["a zero query budget", { limits: { queryBudget: 0 } }, /^limits\.queryBudget$/],
    ["a rate limit (fixed by the core)", { limits: { requestsPerMinute: 30 } }, /^limits$/],
    ["an unknown field", { homepage: "https://example.com" }, /^$/],
  ])("refuses %s", (_label, patch, path) => {
    const paths = issuePaths({ ...valid, ...patch });
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(path);
  });

  it("accepts a 41-character id and the limits at their maximums", () => {
    const limits = { timeoutMs: PLUGIN_MAX_TIMEOUT_MS, queryBudget: PLUGIN_MAX_QUERY_BUDGET };
    expect(issuePaths({ ...valid, id: `a${"b".repeat(40)}`, limits })).toEqual([]);
  });

  it.each(["events", "scopes", "settings", "schedules", "outboundHosts"] as const)(
    "requires %s, even when empty",
    (field) => {
      const { [field]: _omitted, ...rest } = valid;
      expect(issuePaths(rest)).toEqual([field]);
      expect(issuePaths({ ...valid, [field]: [] })).toEqual([]);
    },
  );
});

type JsonSchema = {
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
};

/** Paths of object properties without a description, all the way down. */
function undescribed(schema: JsonSchema, at = ""): string[] {
  const out: string[] = [];
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    const path = at ? `${at}.${key}` : key;
    if (!child.description) out.push(path);
    out.push(...undescribed(child, path));
  }
  if (schema.items) out.push(...undescribed(schema.items, `${at}[]`));
  return out;
}

describe("JSON Schemas for the reference", () => {
  it("describes every manifest field", () => {
    const json = z.toJSONSchema(manifestSchema) as JsonSchema;
    expect(json.description).toBeTruthy();
    expect(undescribed(json)).toEqual([]);
  });

  it.each([
    ["events request", eventsRequestSchema],
    ["scheduled request", scheduledRequestSchema],
    ["api access", apiAccessSchema],
  ])("renders the %s schema with its top-level fields described", (_name, schema) => {
    const json = z.toJSONSchema(schema) as JsonSchema;
    expect(json.description).toBeTruthy();
    for (const child of Object.values(json.properties ?? {})) {
      expect(child.description).toBeTruthy();
    }
  });
});

describe("012 additions: instances, retries, generated secrets, any host", () => {
  const url = { key: "url", label: "URL", type: "url", required: true } as const;
  const secret = { key: "secret", label: "Secret", type: "secret", required: true } as const;

  it("accepts a multi-instance plugin with extended retries, a generated secret and '*'", () => {
    const m = definePlugin({
      ...valid,
      settings: [url, { ...secret, generated: true }],
      outboundHosts: ["*"],
      instances: { max: 20, itemName: "webhook" },
      delivery: { retries: "extended" },
    });
    expect(m.instances).toEqual({ max: 20, itemName: "webhook" });
    expect(m.delivery?.retries).toBe("extended");
    expect(m.settings[1]?.generated).toBe(true);
  });

  it("refuses a generated field that isn't a secret", () => {
    expect(issuePaths({ ...valid, settings: [{ ...url, generated: true }] })).toEqual([
      "settings.0.generated",
    ]);
  });

  it("refuses '*' without a url setting", () => {
    expect(issuePaths({ ...valid, outboundHosts: ["*"] })).toEqual(["outboundHosts"]);
  });

  it("refuses instances outside 2–50 and an item name that isn't lowercase words", () => {
    expect(issuePaths({ ...valid, instances: { max: 1, itemName: "webhook" } })).toEqual([
      "instances.max",
    ]);
    expect(issuePaths({ ...valid, instances: { max: 51, itemName: "webhook" } })).toEqual([
      "instances.max",
    ]);
    expect(issuePaths({ ...valid, instances: { max: 5, itemName: "Webhook!" } })).toEqual([
      "instances.itemName",
    ]);
  });

  it("refuses an unknown retry policy", () => {
    expect(issuePaths({ ...valid, delivery: { retries: "forever" } })).toEqual([
      "delivery.retries",
    ]);
  });

  it("lets a test delivery through the protocol, and attempts past 5", () => {
    const body = eventsRequestSchema.shape.delivery.parse({ id: "d", attempt: 8, test: true });
    expect(body).toEqual({ id: "d", attempt: 8, test: true });
  });
});
