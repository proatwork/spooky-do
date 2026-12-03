/**
 * User Story 8 (tasks.md T178): the deactivate confirmation states the session count, the
 * user's open window goes to sign-in within 5 s (SC-003), sign-in says the account is
 * deactivated, and the audit log lists it.
 */
import { expect, test } from "@playwright/test";
import {
  ADMIN,
  INVITEE_PASSWORD,
  newMemberInNewWorkspace,
  signInAsAdmin,
  submitSignIn,
} from "./support";

const DEACTIVATED = "Your account is deactivated. Contact your administrator.";
/** SC-003: deactivation reaches every open session within 5 seconds. */
const SC_003_LIMIT_MS = 5_000;

test("deactivating a signed-in user signs them out everywhere and is audited", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const member = await newMemberInNewWorkspace(browser, page, testInfo, "Oversight");

  await page.goto("/settings/deployment/users");
  await page.getByLabel("Search people by name or email").fill(member.email);
  const row = page.getByRole("listitem").filter({ hasText: member.email });
  await expect(row.getByText("1 active session")).toBeVisible();
  await row.getByRole("button", { name: "Deactivate" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(`Deactivate ${member.name}? This ends 1 active session and blocks sign-in.`),
  ).toBeVisible();

  const started = Date.now();
  await dialog.getByRole("button", { name: "Deactivate" }).click();
  await expect(member.page).toHaveURL(/\/sign-in\?error=ACCOUNT_DEACTIVATED$/, {
    timeout: SC_003_LIMIT_MS,
  });
  expect(Date.now() - started).toBeLessThan(SC_003_LIMIT_MS);
  await expect(member.page.getByText(DEACTIVATED)).toBeVisible();

  // Signing in again is refused with the same sentence.
  await submitSignIn(member.page, member.email, INVITEE_PASSWORD);
  await expect(member.page.getByRole("alert")).toHaveText(DEACTIVATED);
  await member.context.close();

  await page.goto("/settings/deployment/audit");
  await expect(page.getByText(`${ADMIN.name} deactivated ${member.name}`)).toBeVisible();
});
