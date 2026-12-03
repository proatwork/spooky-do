/**
 * User Story 3: create workspaces and invite people (spec scenarios 1–6, FR-009–FR-012). Runs
 * after us1-claim with no email configured, so every invitation shows a link to copy. Every
 * browser project runs this file against the same database, so names and emails are unique.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  ADMIN,
  acceptAsNewPerson,
  expireInvitation,
  INVITEE_PASSWORD,
  invitationIdFromLink,
  inviteFromMembersPage,
  openSignedOut,
  openWorkspace,
  settledReload,
  signIn,
  signInAsAdmin,
  signOut,
  unique,
  uniqueEmail,
} from "./support";

const askForNew = (workspace: string) => `Ask ${ADMIN.name} or a ${workspace} admin for a new one.`;

/** Creates a workspace from the admin page and opens it. */
async function createWorkspace(page: Page, name: string): Promise<string> {
  await page.goto("/settings/deployment/workspaces");
  await page.getByRole("button", { name: "Create workspace" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Workspace name").fill(name);
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  return openWorkspace(page, name);
}

/** The member or invitation row that mentions this email. */
const rowWith = (page: Page, email: string) =>
  page.getByRole("listitem").filter({ hasText: email });

test.describe.configure({ mode: "serial" });

/** One workspace per browser project, created by the first test and used by the rest. */
const workspaceByProject = new Map<string, string>();
let workspace: string;

test.beforeEach(async ({ page }, testInfo) => {
  await signInAsAdmin(page);
  const project = testInfo.project.name;
  if (!workspaceByProject.has(project)) {
    workspaceByProject.set(project, `Design ${unique(testInfo)}`);
  }
  workspace = workspaceByProject.get(project) ?? "";
});

test("an invitee registers with name and password and sees only that workspace", async ({
  page,
  browser,
}, testInfo) => {
  const id = await createWorkspace(page, workspace);
  const email = uniqueEmail("bo", testInfo);
  const link = await inviteFromMembersPage(page, email);

  const invitee = await acceptAsNewPerson(browser, link, "Bo Li");
  await expect(invitee.page).toHaveURL(`/workspace/${id}`);
  await expect(invitee.page.getByRole("heading", { level: 1, name: workspace })).toBeVisible();
  await invitee.page.getByRole("button", { name: "Switch workspace" }).click();
  // Feature 002: the switcher's rows are combobox options, not menu items.
  await expect(invitee.page.getByRole("option")).toHaveText([workspace]);
  await invitee.page.keyboard.press("Escape");

  // No onboarding for invitees, and signing in again lands in the workspace.
  await signOut(invitee.page);
  await signIn(invitee.page, email, INVITEE_PASSWORD);
  await expect(invitee.page).toHaveURL(`/workspace/${id}`);

  // The admin sees the new member, with their role.
  await settledReload(page);
  await expect(rowWith(page, email)).toContainText("Member");
  await invitee.context.close();
});

test("a revoked invitation explains who to ask for a new one", async ({
  page,
  browser,
}, testInfo) => {
  await openWorkspace(page, workspace);
  const email = uniqueEmail("revoked", testInfo);
  const link = await inviteFromMembersPage(page, email);

  await rowWith(page, email).getByRole("button", { name: "Revoke" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Revoke" }).click();
  await expect(rowWith(page, email)).toBeHidden();

  const visitor = await openSignedOut(browser, link);
  await expect(
    visitor.page.getByRole("heading", { name: "This invitation was withdrawn" }),
  ).toBeVisible();
  await expect(visitor.page.getByText(askForNew(workspace))).toBeVisible();
  await visitor.context.close();
});

test("resending issues a new link and the old one stops working", async ({
  page,
  browser,
}, testInfo) => {
  await openWorkspace(page, workspace);
  const email = uniqueEmail("resent", testInfo);
  const oldLink = await inviteFromMembersPage(page, email);

  await rowWith(page, email).getByRole("button", { name: "Resend" }).click();
  const dialog = page.getByRole("dialog");
  const newLink = await dialog.getByLabel("Invitation link").inputValue();
  expect(newLink).not.toBe(oldLink);
  await dialog.getByRole("button", { name: "Close" }).click();

  const old = await openSignedOut(browser, oldLink);
  await expect(
    old.page.getByRole("heading", { name: "This invitation was withdrawn" }),
  ).toBeVisible();
  await old.context.close();

  const fresh = await openSignedOut(browser, newLink);
  await expect(fresh.page.getByRole("button", { name: "Create account and join" })).toBeVisible();
  await expect(fresh.page.getByText(email)).toBeVisible();
  await fresh.context.close();
});

test("an expired invitation explains who to ask for a new one", async ({
  page,
  browser,
}, testInfo) => {
  await openWorkspace(page, workspace);
  const link = await inviteFromMembersPage(page, uniqueEmail("expired", testInfo));
  expireInvitation(invitationIdFromLink(link));

  const visitor = await openSignedOut(browser, link);
  await expect(
    visitor.page.getByRole("heading", { name: "This invitation has expired" }),
  ).toBeVisible();
  await expect(visitor.page.getByText(askForNew(workspace))).toBeVisible();
  await visitor.context.close();
});
