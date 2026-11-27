import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/** Test-only secrets. Real deployments set these with `wrangler secret put`. */
const TEST_SECRETS = {
  AUTH_SECRET: "test-auth-secret-0123456789abcdef0123456789abcdef",
  SECRETS_KEY: "test-secrets-key-0123456789abcdef0123456789abcdef",
  SETUP_CODE: "test-code-123",
};

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { ...TEST_SECRETS, TEST_MIGRATIONS: migrations },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/setup.ts"],
      coverage: {
        provider: "istanbul" as const,
        include: ["src/**"],
        thresholds: {
          "src/auth/**": { lines: 85, branches: 75 },
          "src/permissions/**": { lines: 90, branches: 80 },
        },
      },
    },
  };
});
