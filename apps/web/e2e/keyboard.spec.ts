/**
 * Feature 002 SC-003, FR-025: 001's flows done with the keyboard alone, with a visible focus
 * ring at every step. No pointer events are used: focus moves only with Tab, arrows and Enter.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { ADMIN, FIRST_WORKSPACE, settledGoto, uniqueEmail } from "./support";

/** More than any page has focusable elements before the one we want. */
const MAX_TABS = 80;

/** Fails unless the focused element shows a focus ring (an outline wider than 0). */
async function expectFocusRing(page: Page) {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    // FileButton draws the ring on its visible button while the real input has focus.
    const target =
      el.matches("input[type=file]") && el.nextElementSibling instanceof HTMLElement
        ? el.nextElementSibling
        : el;
    const style = getComputedStyle(target);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(ring, "something has focus").not.toBeNull();
  expect(ring?.style, "focus ring style").not.toBe("none");
  expect(ring?.width, "focus ring width").toBeGreaterThan(0);
}

/**
 * WebKit on macOS moves Tab only between form controls, as Safari does by default; Option+Tab
 * also reaches links, which is what a Safari keyboard user presses.
 */
let TAB = "Tab";

/** Presses Tab until `target` has focus, checking the ring when it arrives. */
async function tabTo(page: Page, target: Locator, backwards = false) {
  const isFocused = () => target.evaluate((el) => el === document.activeElement).catch(() => false);
  // Firefox doesn't wrap from the end of the page back to its start, so try the other way too.
  for (const reverse of [backwards, !backwards]) {
    const key = reverse ? `Shift+${TAB}` : TAB;
    for (let i = 0; i < MAX_TABS; i++) {
      if (await isFocused()) {
        await expectFocusRing(page);
        return;
      }
      await page.keyboard.press(key);
    }
  }
  throw new Error(`Couldn't reach ${target} with ${TAB}`);
}

/** Presses ArrowDown in the open menu until the item named `name` is highlighted. */
async function arrowTo(page: Page, name: string) {
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  for (let i = 0; i < MAX_TABS; i++) {
    const highlighted = menu.locator("[data-highlighted]");
    if (
      (await highlighted.count()) > 0 &&
      (await highlighted.first().textContent())?.trim() === name
    ) {
      // The menu opens with a short fade; wait until the item really has focus.
      await expect(highlighted.first()).toBeFocused();
      return;
    }
    await page.keyboard.press("ArrowDown");
  }
  throw new Error(`No menu item "${name}"`);
}

test("every 001 flow works from the keyboard alone, with a visible focus ring", async ({
  page,
  browserName,
}, testInfo) => {
  TAB = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  // Sign in.
  await settledGoto(page, "/sign-in");
  await tabTo(page, page.getByLabel("Email", { exact: true }));
  await page.keyboard.type(ADMIN.email);
  await tabTo(page, page.getByLabel("Password", { exact: true }));
  await page.keyboard.type(ADMIN.password);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/workspace\//);
  await page.waitForLoadState("networkidle");

  // "Skip to content" comes first.
  await page.keyboard.press(TAB);
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await expectFocusRing(page);

  // Open a workspace with the switcher.
  await tabTo(page, page.getByRole("button", { name: "Switch workspace" }));
  await page.keyboard.press("Enter");
  const filter = page.getByRole("combobox", { name: "Find a workspace" });
  await expect(filter).toBeFocused();
  await page.keyboard.type(FIRST_WORKSPACE);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: FIRST_WORKSPACE })).toBeVisible();

  // Invite someone.
  const nav = page.getByRole("navigation", { name: "Main" });
  await tabTo(page, nav.getByRole("link", { name: "Members" }));
  await page.keyboard.press("Enter");
  await tabTo(page, page.getByRole("button", { name: "Invite people" }));
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await tabTo(page, dialog.getByLabel("Email", { exact: true }));
  const email = uniqueEmail("keys", testInfo);
  await page.keyboard.type(email);
  await tabTo(page, dialog.getByRole("button", { name: "Send invitation" }));
  await page.keyboard.press("Enter");
  await expect(dialog.getByLabel("Invitation link")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Change a role, then put it back. Focus arrives by Tab; the native select's own picker
  // differs per browser and OS, so the value is chosen with selectOption, still without a pointer.
  const roleSelects = page.getByRole("combobox", { name: /^Role of / });
  if ((await roleSelects.count()) > 1) {
    const select = roleSelects.nth(1);
    await tabTo(page, select);
    const before = await select.inputValue();
    const other = before === "viewer" ? "member" : "viewer";
    await select.selectOption(other);
    await expect(select).toHaveValue(other);
    await select.selectOption(before);
    await expect(select).toHaveValue(before);
  }

  // Save the profile, through the account menu.
  await tabTo(page, page.getByRole("button", { name: "Account menu" }));
  await page.keyboard.press("Enter");
  await arrowTo(page, "Profile");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
  const position = page.getByLabel("Position (optional)");
  await tabTo(page, position);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Keyboard tester");
  await tabTo(page, page.getByRole("button", { name: "Save", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved.")).toBeVisible();

  // Change the appearance with the arrow keys, then put it back.
  const themes = page.getByRole("radiogroup", { name: "Theme" });
  const current = themes.getByRole("radio", { checked: true });
  await tabTo(page, current, true);
  await page.keyboard.press("ArrowLeft");
  await expect(themes.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.keyboard.press("ArrowRight");
  await expect(themes.getByRole("radio", { name: "Auto (match this device)" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Search the admin's user list.
  await tabTo(page, nav.getByRole("link", { name: "Admin" }));
  await page.keyboard.press("Enter");
  await tabTo(page, nav.getByRole("link", { name: "Users" }));
  await page.keyboard.press("Enter");
  await tabTo(page, page.getByLabel("Search people by name or email"));
  await page.keyboard.type(ADMIN.email);
  await expect(page.getByRole("listitem").filter({ hasText: ADMIN.email })).toBeVisible();

  // Sign out.
  await tabTo(page, page.getByRole("button", { name: "Account menu" }));
  await page.keyboard.press("Enter");
  await arrowTo(page, "Sign out");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/sign-in$/);
});
