/**
 * User Story 4 (tasks.md T142): the admin's sign-in settings. The secret is never shown again,
 * "Enable" waits for a passing "Test", the provider button appears on sign-in, and the disable
 * dialog states the provider-only count.
 *
 * CI has no live Google tenant, so the test popup is a page served through `context.route` that
 * posts the result the way our callback page does, and the passing result is recorded in the
 * database. The real round trip is covered by the server's Vitest tests and quickstart scenario 8.
 *
 * Providers are deployment-wide, and every browser project runs this file against one database:
 * the test turns Google off again however it ends.
 */
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  markProviderTestPassed,
  sameOrigin,
  settledReload,
  signInAsAdmin,
  unique,
} from "./support";

const WORKS = "Google sign-in works.";
const REJECTED = "Google rejected the credentials: invalid_client. Check the client ID and secret.";
const SECRET_SAVED = "Secret saved. It can't be shown again; enter a new one only to replace it.";
const POPUP_PATH = "/e2e/provider-test-popup";
/** What the disable dialog is told, so it shows the count sentence (no one here is Google-only). */
const PROVIDER_ONLY_COUNT = 2;

/** Answers "Test" with a stand-in popup that posts `result` to the opener, like our callback page. */
async function fakeTestPopup(context: BrowserContext, result: { ok: boolean; message: string }) {
  await context.unroute("**/api/admin/providers/google/test");
  await context.unroute(`**${POPUP_PATH}`);
  await context.route("**/api/admin/providers/google/test", (route) =>
    route.fulfill({
      json: { authorizeUrl: new URL(POPUP_PATH, route.request().url()).toString() },
    }),
  );
  await context.route(`**${POPUP_PATH}`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>window.opener.postMessage(${JSON.stringify({
        type: "ppm-provider-test",
        ...result,
      })}, location.origin); window.close();</script>`,
    }),
  );
}

async function turnGoogleOff(page: Page) {
  await page.request.post("/api/admin/providers/google/disable", {
    data: { endSessionsOfProviderOnlyUsers: false },
    headers: sameOrigin(page),
  });
}

test("Google sign-in: write-only secret, test before enable, button, disable", async ({
  page,
  browser,
}, testInfo) => {
  const secret = `e2e-secret-${unique(testInfo)}`;
  await signInAsAdmin(page);
  // A previous browser project may have stopped half-way.
  await turnGoogleOff(page);
  try {
    // Firefox aborts a goto that overlaps the app's own client-side navigation.
    await page.waitForLoadState("networkidle");
    await page.goto("/settings/deployment/sign-in");
    const google = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Google", level: 2 }),
    });

    await google.getByLabel("Client ID").fill("e2e-client.apps.googleusercontent.com");
    await google.getByLabel("Client secret").fill(secret);
    await google.getByRole("button", { name: "Save credentials" }).click();
    await expect(google.getByText("Credentials saved. Run a test before enabling.")).toBeVisible();

    // SC-006: saved, never shown again, not even in the API response.
    await settledReload(page);
    await expect(google.getByText(SECRET_SAVED)).toBeVisible();
    await expect(google.getByLabel("Client secret")).toHaveValue("");
    expect(await page.content()).not.toContain(secret);
    const listed = await page.request.get("/api/admin/providers");
    expect(await listed.text()).not.toContain(secret);

    // Saving reset the last test, so Enable waits for a new one.
    const enable = google.getByRole("button", { name: "Enable" });
    await expect(enable).toBeDisabled();

    // A failing test says what to fix and leaves Enable blocked.
    await fakeTestPopup(page.context(), { ok: false, message: REJECTED });
    await Promise.all([
      page.waitForEvent("popup"),
      google.getByRole("button", { name: "Test" }).click(),
    ]);
    await expect(google.getByText(REJECTED)).toBeVisible();
    await expect(enable).toBeDisabled();

    // A passing test, recorded as the real callback would, unblocks Enable.
    markProviderTestPassed("google", WORKS);
    await fakeTestPopup(page.context(), { ok: true, message: WORKS });
    await Promise.all([
      page.waitForEvent("popup"),
      google.getByRole("button", { name: "Test" }).click(),
    ]);
    await expect(google.getByText(WORKS)).toBeVisible();
    await expect(enable).toBeEnabled();
    await enable.click();
    await expect(google.getByText("Google sign-in is on.")).toBeVisible();

    // The button appears on the sign-in page, for anyone.
    const visitor = await browser.newContext();
    const signInPage = await visitor.newPage();
    await signInPage.goto("/sign-in");
    await expect(signInPage.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await visitor.close();

    // Disabling states how many people sign in only with Google.
    await page.route("**/api/admin/providers/google/provider-only-users", (route) =>
      route.fulfill({ json: { count: PROVIDER_ONLY_COUNT } }),
    );
    await google.getByRole("button", { name: "Disable" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText(
        `${PROVIDER_ONLY_COUNT} people sign in only with Google. They'll need another method next time. End their sessions now?`,
      ),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Turn off only" }).click();
    await expect(google.getByText("Google sign-in is off.")).toBeVisible();
  } finally {
    await turnGoogleOff(page);
  }
});
