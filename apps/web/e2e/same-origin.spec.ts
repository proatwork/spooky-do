/**
 * Feature 005 SC-006 and FR-019 (quickstart 14): loading any screen makes no request to a site
 * other than the deployment; icons and the typeface come from it.
 */
import { expect, test } from "@playwright/test";
import {
  expectOnlySameOrigin,
  FIRST_WORKSPACE,
  openWorkspace,
  recordRequests,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
} from "./support";

test("no screen fetches anything from another site", async ({ page }) => {
  recordRequests(page);
  for (const path of ["/sign-in", "/reset-password"]) await settledGoto(page, path);
  await signInAsAdmin(page);
  const id = await openWorkspace(page, FIRST_WORKSPACE);
  const made = await page.request.post(`/api/workspaces/${id}/projects`, {
    data: { name: "Same origin", key: "SAME" },
    headers: sameOrigin(page),
  });
  expect([201, 409]).toContain(made.status());
  if (made.status() === 201) {
    await page.request.post(`/api/workspaces/${id}/projects/SAME/tasks`, {
      data: { title: "Check requests" },
      headers: sameOrigin(page),
    });
  }
  for (const path of [
    "/onboarding",
    `/workspace/${id}`,
    `/settings/workspace/${id}/members`,
    `/settings/workspace/${id}/general`,
    `/settings/workspace/${id}/audit`,
    "/settings/account",
    "/settings/deployment/workspaces",
    "/settings/deployment/users",
    "/settings/deployment/sign-in",
    "/settings/deployment/domains",
    "/settings/deployment/audit",
    `/workspace/${id}/p/SAME/board`,
    `/workspace/${id}/p/SAME/board?task=SAME-1`,
    `/workspace/${id}/p/SAME/list`,
    `/workspace/${id}/p/SAME/activity`,
    `/workspace/${id}/p/SAME/archive`,
    `/workspace/${id}/p/SAME/settings`,
    `/workspace/${id}/t/SAME-1`,
    `/workspace/${id}/projects/archived`,
  ]) {
    await settledGoto(page, path);
  }
  // The font really is in use, and was served by the deployment.
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font).toContain("Geist Variable");
  const faces = await page.evaluate(
    async () => (await document.fonts.load('16px "Geist Variable"')).length,
  );
  expect(faces).toBeGreaterThan(0);
  expectOnlySameOrigin(page);
});
