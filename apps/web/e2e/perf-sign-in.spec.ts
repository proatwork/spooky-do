/**
 * SC-004 (tasks.md T190): 95% of sign-ins complete within 2 seconds of submitting. Measures 20
 * email sign-ins from the click to the landing workspace, in Chromium only: the target is about
 * the server and the app, not browser differences. The timings are attached to the report.
 */
import { expect, test } from "@playwright/test";
import { ADMIN, WORKSPACE_PATH } from "./support";

const SIGN_INS = 20;
const P95 = 0.95;
const SC_004_LIMIT_MS = 2_000;

function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? Number.NaN;
}

test("p95 sign-in time stays under 2 s over 20 sign-ins", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "measured once, in Chromium");
  const durations: number[] = [];
  for (let i = 0; i < SIGN_INS; i++) {
    await page.context().clearCookies();
    await page.goto("/sign-in");
    // Typing isn't part of SC-004: time from the click to the landing workspace.
    await page.getByLabel("Email", { exact: true }).fill(ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    const started = Date.now();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(WORKSPACE_PATH);
    durations.push(Date.now() - started);
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const p95 = percentile(sorted, P95);
  await testInfo.attach("sign-in-timings", {
    body: JSON.stringify({ durationsMs: durations, p95Ms: p95 }, null, 2),
    contentType: "application/json",
  });
  expect(p95, `p95 of ${SIGN_INS} sign-ins (ms)`).toBeLessThan(SC_004_LIMIT_MS);
});
