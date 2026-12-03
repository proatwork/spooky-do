/**
 * User Story 7 (tasks.md T171), with no email configured: the reset page says to ask an admin;
 * the admin sets a temporary password; the member's open window goes to sign-in; and the next
 * sign-in forces a new password.
 */
import { expect, test } from "@playwright/test";
import { newMemberInNewWorkspace, signInAsAdmin, submitSignIn } from "./support";

const ASK_ADMIN =
  "Password reset by email isn't available here. Ask your administrator to reset it.";
const TEMPORARY_PASSWORD = "temporary password 42";
/** SC-003 applies to every session the reset ends. */
const SESSION_END_LIMIT_MS = 5_000;

test("without email the reset page says to ask an admin", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page).toHaveURL(/\/reset-password$/);
  // The reset page loads lazily; wait for it, or the sign-in page's Email field gets filled.
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email").fill("someone@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(ASK_ADMIN)).toBeVisible();
});

test("an admin's temporary password ends the member's sessions and forces a change", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const member = await newMemberInNewWorkspace(browser, page, testInfo, "Reset");

  await page.goto("/settings/deployment/users");
  await page.getByLabel("Search people by name or email").fill(member.email);
  const row = page.getByRole("listitem").filter({ hasText: member.email });
  await row.getByRole("button", { name: "Reset password" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Temporary password").fill(TEMPORARY_PASSWORD);
  await dialog.getByRole("button", { name: "Set temporary password" }).click();
  await expect(
    dialog.getByText(`Done. ${member.name} must choose a new password at their next sign-in.`),
  ).toBeVisible();

  // The member's open window is signed out.
  await expect(member.page).toHaveURL(/\/sign-in/, { timeout: SESSION_END_LIMIT_MS });

  await submitSignIn(member.page, member.email, TEMPORARY_PASSWORD);
  await expect(member.page).toHaveURL(/\/change-password$/);
  await expect(member.page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
  await member.context.close();
});
