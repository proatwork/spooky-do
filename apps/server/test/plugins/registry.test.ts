/**
 * Feature 011 T006 (FR-001, FR-019; research R1, R2): the registry and wrangler.jsonc list the
 * same plugins; no plugin Worker has a database, storage or secret binding; every manifest is
 * valid; the rate-limit binding matches the documented limit.
 */
import { manifestSchema } from "@ppm/plugin-kit";
import { PLUGIN_RATE_LIMIT_PER_MINUTE } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import sampleConfig from "../../../../plugins/sample/wrangler.jsonc?raw";
import webhooksConfig from "../../../../plugins/webhooks/wrangler.jsonc?raw";
import { PLUGIN_REGISTRY } from "../../src/plugins/registry";
import wrangler from "../../wrangler.jsonc?raw";

/** Every plugin's wrangler.jsonc, by service name. Add a plugin's config here with its entry. */
const PLUGIN_CONFIGS: Record<string, string> = {
  "ppm-plugin-sample": sampleConfig,
  "ppm-plugin-webhooks": webhooksConfig,
};

const parse = (jsonc: string) =>
  JSON.parse(jsonc.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")) as Record<
    string,
    unknown
  >;

const core = parse(wrangler) as {
  services: { binding: string; service: string }[];
  ratelimits: { name: string; simple: { limit: number; period: number } }[];
};

/** Bindings that would give a plugin data or secrets of its own (constitution IV). */
const FORBIDDEN_KEYS = [
  "d1_databases",
  "r2_buckets",
  "kv_namespaces",
  "durable_objects",
  "queues",
  "services",
  "vars",
  "secrets_store_secrets",
  "hyperdrive",
  "vectorize",
  "analytics_engine_datasets",
];

describe("the plugin registry (T006)", () => {
  it("binds exactly the registered plugins", () => {
    const bound = core.services.filter((s) => s.binding.startsWith("PLUGIN_"));
    expect(bound.map((s) => s.binding).sort()).toEqual(
      PLUGIN_REGISTRY.map((p) => p.binding).sort(),
    );
    expect(bound.map((s) => s.service).sort()).toEqual(Object.keys(PLUGIN_CONFIGS).sort());
  });

  it("gives no plugin Worker a database, storage or secret binding (FR-019)", () => {
    for (const [service, jsonc] of Object.entries(PLUGIN_CONFIGS)) {
      const config = parse(jsonc);
      expect(config.name, service).toBe(service);
      for (const key of FORBIDDEN_KEYS) expect(config[key], `${service}: ${key}`).toBeUndefined();
    }
  });

  it("has valid manifests with unique IDs", () => {
    for (const { manifest } of PLUGIN_REGISTRY) {
      expect(manifestSchema.safeParse(manifest).success, manifest.id).toBe(true);
    }
    const ids = PLUGIN_REGISTRY.map((p) => p.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("rate limits plugins at the documented limit", () => {
    expect(core.ratelimits.find((r) => r.name === "PLUGIN_RATE_LIMITER")?.simple).toEqual({
      limit: PLUGIN_RATE_LIMIT_PER_MINUTE,
      period: 60,
    });
  });
});
