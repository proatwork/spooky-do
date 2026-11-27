/**
 * The P1 journey (spec SC-001): from the freshly claimed deployment, the admin invites a
 * colleague during onboarding, and the colleague joins and signs in. The claim itself is
 * us1-claim, which the "journey" project depends on (playwright.config.ts). The duration of
 * each leg is logged and attached to the report.
 *
 * It runs once, in Chromium: onboarding's invite step is offered only until the first
 * invitation exists, so this must run before any other spec invites anyone.
 */
import { expect, test } from "@playwright/test";
import {
  acceptAsNewPerson,
  FIRST_WORKSPACE,
  INVITEE_PASSWORD,
  NO_EMAIL_NOTICE,
  signIn,
  signInAsAdmin,
  signOut,
  WORKSPACE_PATH,
} from "./support";

/** SC-001: claim to a signed-in colleague within 10 minutes. */
const SC_001_LIMIT_MS = 10 * 60 * 1000;
const COLLEAGUE = { name: "Bo Li", email: "bo.li@example.com" };

test("the admin invites a colleague during onboarding, who joins and signs in", async ({
  page,
  browser,
}, testInfo) => {
  const started = Date.now();
  const legs: Record<string, number> = {};
  const lap = (leg: string) => {
    legs[leg] = Date.now() - started;
  };

  await signInAsAdmin(page);
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Invite your colleagues" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(COLLEAGUE.email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(NO_EMAIL_NOTICE)).toContainText(COLLEAGUE.email);
  const link = await page.getByLabel("Invitation link").inputValue();
  lap("invited");

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "You're all set." })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(WORKSPACE_PATH);

  const colleague = await acceptAsNewPerson(browser, link, COLLEAGUE.name);
  await expect(
    colleague.page.getByRole("heading", { level: 1, name: FIRST_WORKSPACE }),
  ).toBeVisible();
  lap("joined");

  await signOut(colleague.page);
  await signIn(colleague.page, COLLEAGUE.email, INVITEE_PASSWORD);
  await expect(colleague.page).toHaveURL(WORKSPACE_PATH);
  await expect(
    colleague.page.getByRole("heading", { level: 1, name: FIRST_WORKSPACE }),
  ).toBeVisible();
  lap("signedIn");
  await colleague.context.close();

  const total = Date.now() - started;
  const summary = `SC-001 journey: invited ${legs.invited} ms, joined ${legs.joined} ms, signed in ${legs.signedIn} ms`;
  console.log(summary);
  testInfo.annotations.push({ type: "SC-001", description: summary });
  expect(total).toBeLessThan(SC_001_LIMIT_MS);
});
