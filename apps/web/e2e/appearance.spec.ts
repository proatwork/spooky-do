/**
 * Feature 002 User Story 2: appearance follows the account (FR-019), never flashes (FR-020,
 * SC-004), follows the device in Auto (FR-017) and goes back when a save fails (FR-018).
 * Each test uses its own new member, so the shared admin keeps its appearance.
 */
import { type Browser, expect, type Page, type TestInfo, test } from "@playwright/test";
import {
  INVITEE_PASSWORD,
  newMemberInNewWorkspace,
  settledGoto,
  signIn,
  signInAsAdmin,
} from "./support";

/** research R5 / styles.css: the dark theme's page surface. */
const DARK_SURFACE = "oklch(0.2 0.008 260)";
const API_DELAY_MS = 2_000;
const SAVE_FAILED = "We couldn't save your appearance, so it's back to how it was. Try again.";

const attr = (page: Page, name: string) =>
  page.evaluate((n) => document.documentElement.getAttribute(n), name);

async function newMember(browser: Browser, testInfo: TestInfo, label: string) {
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signInAsAdmin(admin);
  const member = await newMemberInNewWorkspace(browser, admin, testInfo, label);
  await adminContext.close();
  return member;
}

async function choose(page: Page, group: "Theme" | "Accent", name: string) {
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/me") && r.request().method() === "PATCH",
  );
  // The account page's control; the sidebar's bottom row has a compact Theme switch too.
  await page
    .getByRole("main")
    .getByRole("radiogroup", { name: group })
    .getByRole("radio", { name })
    .click();
  return saved;
}

test("Dark and Teal chosen in one browser apply in another after sign-in", async ({
  browser,
}, testInfo) => {
  const member = await newMember(browser, testInfo, "Look");
  await settledGoto(member.page, "/settings/account");
  expect((await choose(member.page, "Theme", "Dark")).status()).toBe(200);
  expect((await choose(member.page, "Accent", "Teal")).status()).toBe(200);
  expect(await attr(member.page, "data-theme")).toBe("dark");
  expect(await attr(member.page, "data-accent")).toBe("teal");

  const other = await browser.newContext({ colorScheme: "light" });
  const page = await other.newPage();
  await signIn(page, member.email, INVITEE_PASSWORD);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "teal");
  await other.close();
  await member.context.close();
});

test("no flash: the remembered appearance is painted before any API answers", async ({
  browser,
}, testInfo) => {
  const member = await newMember(browser, testInfo, "Flash");
  const { page } = member;
  await settledGoto(page, "/settings/account");
  await choose(page, "Theme", "Dark");
  await choose(page, "Accent", "Teal");

  async function firstPaint(target: Page, url: string) {
    // Only requests this navigation makes count; the previous page may still be finishing.
    await target.waitForLoadState("networkidle").catch(() => undefined);
    const ours = new Set<object>();
    let answered = 0;
    target.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) ours.add(r);
    });
    target.on("response", (r) => {
      if (ours.has(r.request())) answered++;
    });
    await target.route("**/api/**", async (route) => {
      await new Promise((r) => setTimeout(r, API_DELAY_MS));
      await route.continue().catch(() => undefined);
    });
    await target.goto(url, { waitUntil: "domcontentloaded" });
    const seen = await target.evaluate((expected) => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = expected;
      document.body.append(probe);
      const want = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const root = document.documentElement;
      return {
        theme: root.dataset.theme,
        accent: root.dataset.accent,
        background: getComputedStyle(root).backgroundColor,
        want,
      };
    }, DARK_SURFACE);
    expect(answered, "no API response may have arrived yet").toBe(0);
    expect(seen.theme).toBe("dark");
    expect(seen.accent).toBe("teal");
    expect(seen.background).toBe(seen.want);
    await target.unroute("**/api/**");
  }

  // A signed-in page in the same browser.
  await firstPaint(page, "/settings/account");

  // The sign-in page, in a signed-out browser that remembers the appearance.
  const origin = new URL(page.url()).origin;
  const signedOut = await browser.newContext({
    colorScheme: "light",
    storageState: {
      cookies: [],
      origins: [
        {
          origin,
          localStorage: [
            { name: "ppm.appearance", value: JSON.stringify({ theme: "dark", accent: "teal" }) },
          ],
        },
      ],
    },
  });
  await firstPaint(await signedOut.newPage(), "/sign-in");
  await signedOut.close();
  await member.context.close();
});

test("Auto follows the device without a reload", async ({ browser }, testInfo) => {
  const member = await newMember(browser, testInfo, "Auto");
  const { page } = member;
  await settledGoto(page, "/settings/account");
  await choose(page, "Theme", "Dark");
  await choose(page, "Theme", "Auto (match this device)");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await member.context.close();
});

test("a failed save goes back to the previous accent and says so", async ({
  browser,
}, testInfo) => {
  const member = await newMember(browser, testInfo, "Fail");
  const { page } = member;
  await settledGoto(page, "/settings/account");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");
  await page.route("**/api/me", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "INTERNAL_ERROR", message: "x", details: {} }),
        })
      : route.continue(),
  );

  await page
    .getByRole("radiogroup", { name: "Accent" })
    .getByRole("radio", { name: "Rose" })
    .click();

  await expect(page.getByText(SAVE_FAILED)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");
  await expect(
    page.getByRole("radiogroup", { name: "Accent" }).getByRole("radio", { name: "Blue" }),
  ).toHaveAttribute("aria-checked", "true");
  await member.context.close();
});
