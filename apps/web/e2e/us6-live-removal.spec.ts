/**
 * User Story 6 / SC-003: an admin's role change and removal reach the member's open screen within
 * 5 seconds, over the live channel. Two browser contexts: the admin's and the member's.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  ADMIN,
  newMemberInNewWorkspace,
  openWorkspace,
  settledReload,
  signInAsAdmin,
} from "./support";

/** SC-003: at most 5 seconds from the admin action to the notice on screen. */
const SC_003_LIMIT_MS = 5_000;

/** The member row on the open Members page. */
const memberRow = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name });

test("role change and removal show on the member's open screen within 5 s", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const member = await newMemberInNewWorkspace(browser, page, testInfo, "Live");
  const live = member.page;

  // Make sure the member's live channel is up before the admin acts, so connecting doesn't
  // count against the 5 seconds.
  const socket = live.waitForEvent("websocket", (ws) => ws.url().endsWith("/ws/user"));
  await settledReload(live);
  await socket;
  await expect(live.getByRole("heading", { level: 1, name: member.workspaceName })).toBeVisible();

  await settledReload(page);
  await openWorkspace(page, member.workspaceName);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Members", exact: true }).click();

  // Role change.
  let started = Date.now();
  await memberRow(page, member.name).getByLabel(`Role of ${member.name}`).selectOption("viewer");
  await expect(live.getByText(`Your role in ${member.workspaceName} is now Viewer.`)).toBeVisible({
    timeout: SC_003_LIMIT_MS,
  });
  expect(Date.now() - started).toBeLessThan(SC_003_LIMIT_MS);

  // Removal, after the confirmation that states the consequence.
  await memberRow(page, member.name).getByRole("button", { name: "Remove" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(
      `Remove ${member.name} from ${member.workspaceName}? ${member.name} loses access immediately.`,
    ),
  ).toBeVisible();
  started = Date.now();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(
    live.getByText(
      `You no longer have access to ${member.workspaceName}. Contact ${ADMIN.name} if this is a mistake.`,
    ),
  ).toBeVisible({ timeout: SC_003_LIMIT_MS });
  expect(Date.now() - started).toBeLessThan(SC_003_LIMIT_MS);

  // The open screen lost the workspace: it moved to the "no workspace yet" state.
  await expect(live).not.toHaveURL(new RegExp(`/workspace/${member.workspaceId}`));
  await expect(live.getByRole("heading", { name: "You're not in a workspace yet" })).toBeVisible();
  await member.context.close();
});
