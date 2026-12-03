/**
 * User Story 2: sign in and out with email and password (spec scenarios 1–4, FR-004, FR-007,
 * FR-008). Runs after us1-claim, so the deployment is claimed and ADMIN exists. Every browser
 * project runs this file against the same database, so created names and emails are unique.
 */
import { expect, test } from "@playwright/test";
import {
  ADMIN,
  openWorkspace,
  SIGN_IN_FAILED,
  settledReload,
  signIn,
  signInAsAdmin,
  signOut,
  submitSignIn,
  unique,
  uniqueEmail,
  WORKSPACE_PATH,
} from "./support";

/** FR-008: the 6th attempt within the window is blocked. */
const FAILURES_BEFORE_LOCKOUT = 5;
const LOCKED_OUT = /^Too many attempts\. Try again in \d+ minutes?\.$/;
/** A signed-in page; the next-path assertion below spells it out encoded. */
const PROTECTED_PATH = "/settings/account";

test("signing in lands in a workspace, and the session survives a browser restart", async ({
  page,
  browser,
}) => {
  await signInAsAdmin(page);
  await expect(page).toHaveURL(WORKSPACE_PATH);

  // A "restart": a new browser context with only the saved cookies and storage.
  const state = await page.context().storageState();
  const restarted = await browser.newContext({ storageState: state });
  const again = await restarted.newPage();
  await again.goto("/");
  await expect(again).toHaveURL(WORKSPACE_PATH);
  await again.getByRole("button", { name: "Account menu" }).click();
  await expect(again.getByRole("menu")).toContainText(ADMIN.name);
  await restarted.close();
});

test("signing out ends the session, and protected pages need sign-in again", async ({ page }) => {
  await signInAsAdmin(page);
  await signOut(page);

  await page.goto(PROTECTED_PATH);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fprofile$/);
  const me = await page.request.get("/api/me");
  expect(me.status()).toBe(401);
});

test("signing in goes back to the page that asked for it", async ({ page }) => {
  await page.goto(PROTECTED_PATH);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await submitSignIn(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(PROTECTED_PATH);
});

test("a wrong password and an unknown email get the same error", async ({ page }, testInfo) => {
  await page.goto("/sign-in");

  await submitSignIn(page, ADMIN.email, "not the right password");
  await expect(page.getByRole("alert")).toHaveText(SIGN_IN_FAILED);

  await submitSignIn(page, uniqueEmail("nobody", testInfo), "not the right password");
  await expect(page.getByRole("alert")).toHaveText(SIGN_IN_FAILED);

  // A success clears the admin's failure count, so later tests aren't edging toward a lockout.
  await submitSignIn(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(WORKSPACE_PATH);
});

test("the 6th failed attempt says how long to wait", async ({ page }, testInfo) => {
  // An unknown email is counted the same way, and locking it out blocks no one real.
  const email = uniqueEmail("lockout", testInfo);
  await page.goto("/sign-in");
  for (let i = 0; i < FAILURES_BEFORE_LOCKOUT; i++) {
    await submitSignIn(page, email, "wrong password every time");
    await expect(page.getByRole("alert")).toHaveText(SIGN_IN_FAILED);
  }

  await submitSignIn(page, email, "wrong password every time");
  await expect(page.getByRole("alert")).toHaveText(LOCKED_OUT);
});

test("signing in lands in the last-used workspace", async ({ page }, testInfo) => {
  await signInAsAdmin(page);
  const name = `Last used ${unique(testInfo)}`;
  const created = await page.request.post("/api/workspaces", {
    data: { name },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(created.status()).toBe(201);
  // Reload so the switcher lists the new workspace, then switch to it. Let the app's own landing
  // redirect finish first: Firefox aborts a reload that overlaps a client-side navigation.
  await settledReload(page);
  const id = await openWorkspace(page, name);
  await signOut(page);

  await signIn(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(`/workspace/${id}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
});
