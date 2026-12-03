import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { build } from "esbuild";
import { defineConfig } from "vitest/config";

/** Test-only secrets. Real deployments set these with `wrangler secret put`. */
const TEST_SECRETS = {
  AUTH_SECRET: "test-auth-secret-0123456789abcdef0123456789abcdef",
  SECRETS_KEY: "test-secrets-key-0123456789abcdef0123456789abcdef",
  SETUP_CODE: "test-code-123",
};

/** Feature 011: the plugins the core binds, bundled so the test runtime can run them as Workers. */
const PLUGINS = [
  { name: "ppm-plugin-sample", entry: "../../plugins/sample/src/index.ts" },
  { name: "ppm-plugin-webhooks", entry: "../../plugins/webhooks/src/index.ts" },
];

async function bundlePlugins() {
  return Promise.all(
    PLUGINS.map(async (p) => {
      const out = await build({
        entryPoints: [p.entry],
        bundle: true,
        format: "esm",
        platform: "neutral",
        target: "es2024",
        write: false,
      });
      return {
        name: p.name,
        modules: true,
        compatibilityDate: "2026-11-01",
        script: out.outputFiles[0]?.text ?? "",
      };
    }),
  );
}

/**
 * CI splits the suite with `--shard` and checks thresholds once, on the merged report
 * (`--merge-reports`). One shard covers only part of the code, so it never checks them.
 */
const SHARDED = process.argv.some((arg) => arg.startsWith("--shard"));

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  const pluginWorkers = await bundlePlugins();
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { ...TEST_SECRETS, TEST_MIGRATIONS: migrations },
          workers: pluginWorkers,
        },
      }),
    ],
    test: {
      setupFiles: ["./test/setup.ts"],
      coverage: {
        provider: "istanbul" as const,
        include: ["src/**"],
        thresholds: SHARDED
          ? undefined
          : {
              "src/auth/**": { lines: 85, branches: 75 },
              "src/permissions/**": { lines: 90, branches: 80 },
              // Constitution XI: the plugin runtime, the outbox and webhooks (feature 012).
              "src/plugins/**": { lines: 90, branches: 75 },
              // Feature 013: the MCP principal, route map, generator and tool calls.
              "src/mcp/**": { lines: 90, branches: 75 },
              "src/jobs/plugins.ts": { lines: 85, branches: 55 },
              "src/jobs/outbox-drain.ts": { lines: 90, branches: 90 },
              "src/repositories/plugin*.ts": { lines: 95, branches: 80 },
              "src/repositories/event-details.ts": { lines: 95, branches: 70 },
            },
      },
    },
  };
});
