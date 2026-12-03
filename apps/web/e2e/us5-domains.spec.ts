/**
 * User Story 5 (tasks.md T159): company domains, automatic joining with the no-email notice, and
 * enforcement with the preview of who gets blocked. Afterwards an outside password account sees
 * the domain sentence.
 *
 * Domains and enforcement are deployment-wide, and every browser project runs this file against
 * one database. Every other spec uses @example.com accounts, so the company domain is
 * @example.com and the outsider is on example.org. The settings are reset before and after.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  INVITEE_PASSWORD,
  newMemberInNewWorkspace,
  openWorkspace,
  sameOrigin,
  settledReload,
  signInAsAdmin,
  submitSignIn,
  unique,
} from "./support";

const COMPANY_DOMAIN = "@example.com";
const BLOCKED = `Only ${COMPANY_DOMAIN} accounts can sign in here. Contact your administrator.`;
const NO_EMAIL_AUTO_JOIN =
  "Without email, only people signing in with Google, or with Microsoft from your company tenant, can join automatically.";

async function resetDomains(page: Page) {
  const res = await page.request.put("/api/admin/settings/domains", {
    data: { companyDomains: [], requireCompanyDomains: false, confirm: true },
    headers: sameOrigin(page),
  });
  expect(res.status()).toBe(200);
}

test("domains, auto-join and enforcement with its preview", async ({ page, browser }, testInfo) => {
  await signInAsAdmin(page);
  await resetDomains(page);
  try {
    // An outside account, created while enforcement is off.
    const outsider = await newMemberInNewWorkspace(browser, page, testInfo, "Domains", {
      email: `outsider+${unique(testInfo)}@example.org`,
    });
    await outsider.context.close();

    // The company domain.
    await page.goto("/settings/deployment/domains");
    await page.getByRole("textbox", { name: "Company domains" }).fill(COMPANY_DOMAIN);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    // Auto-join for the workspace, with the no-email notice.
    await settledReload(page);
    await openWorkspace(page, outsider.workspaceName);
    // Feature 016: an Admin's Settings link opens the workspace's General page.
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByLabel(/join this workspace automatically/).check();
    await page.getByLabel("Their role").selectOption("viewer");
    await page.getByRole("button", { name: "Save automatic joining" }).click();
    await expect(page.getByText(NO_EMAIL_AUTO_JOIN)).toBeVisible();

    // Enforcement: first the list of who gets blocked, and nothing changes until confirmed.
    await page.goto("/settings/deployment/domains");
    await page.getByLabel(/Require company email domains/).check();
    await page.getByRole("button", { name: "Save" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText(/accounts? outside @example\.com will be blocked from signing in: /),
    ).toContainText(outsider.email);
    await expect(dialog).toContainText("Pending invitations to outside emails will stop working.");
    await dialog.getByRole("button", { name: "Block them and save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    // The outside account can't sign in any more.
    const visitor = await browser.newContext();
    const signInPage = await visitor.newPage();
    await signInPage.goto("/sign-in");
    await submitSignIn(signInPage, outsider.email, INVITEE_PASSWORD);
    await expect(signInPage.getByRole("alert")).toHaveText(BLOCKED);
    await visitor.close();
  } finally {
    await resetDomains(page);
  }
});
