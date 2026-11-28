import { defineConfig, devices } from "@playwright/test";
import { FAKE_EMAIL_PORT } from "./e2e/fake-email";

/** Port for the local `wrangler dev` server that the browser tests run against. */
const PORT = 8788;

/** The setup code the e2e deployment is started with (quickstart scenario 2). */
export const E2E_SETUP_CODE = "test-code-123";
const CLAIM_SPEC = /us1-claim\.spec\.ts$/;
const JOURNEY_SPEC = /p1-journey\.spec\.ts$/;
const BROWSERS = [
  ["chromium", "Desktop Chrome"],
  ["firefox", "Desktop Firefox"],
  ["webkit", "Desktop Safari"],
] as const;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  // One server and one database serve the whole run, and the deployment can be claimed only
  // once. Files run alphabetically, which would put p1-journey before us1-claim, so the order is
  // set with dependencies instead: claim first, then the P1 journey (which needs the onboarding
  // invite step, open only until the first invitation exists), then every browser.
  projects: [
    { name: "claim", testMatch: CLAIM_SPEC, use: { ...devices["Desktop Chrome"] } },
    {
      name: "journey",
      testMatch: JOURNEY_SPEC,
      dependencies: ["claim"],
      use: { ...devices["Desktop Chrome"] },
    },
    ...BROWSERS.map(([name, device]) => ({
      name,
      testIgnore: [CLAIM_SPEC, JOURNEY_SPEC],
      dependencies: ["journey"],
      use: { ...devices[device] },
    })),
  ],
  webServer: [
    {
      // Feature 007: a stand-in for Resend that keeps what it was sent (e2e/fake-email.ts).
      command: "node e2e/fake-email.ts",
      url: `http://localhost:${FAKE_EMAIL_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // A fresh local D1 per run: wipe the e2e state directory, migrate, then serve.
      command: `npx vite build && cd ../server && rm -rf .wrangler/e2e && npx wrangler d1 migrations apply DB --local --persist-to .wrangler/e2e && npx wrangler dev --port ${PORT} --persist-to .wrangler/e2e --test-scheduled --var SETUP_CODE:${E2E_SETUP_CODE} --var AUTH_SECRET:e2e-auth-secret-0123456789abcdef0123456789ab --var SECRETS_KEY:e2e-secrets-key-0123456789abcdef0123456789ab --var EMAIL_API_BASE_URL:http://localhost:${FAKE_EMAIL_PORT}`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
