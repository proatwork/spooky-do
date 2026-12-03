/**
 * Feature 002 SC-003, FR-025: 001's flows done with the keyboard alone, with a visible focus
 * ring at every step. No pointer events are used: focus moves only with Tab, arrows and Enter.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  ADMIN,
  afterPickup,
  FIRST_WORKSPACE,
  newMemberInNewWorkspace,
  openWorkspace,
  sameOrigin,
  settledGoto,
  signIn,
  unique,
  uniqueEmail,
} from "./support";

/** More than any page has focusable elements before the one we want. */
const MAX_TABS = 80;
/** For flows that Tab through more than one long page. */
const LONG_FLOW_TIMEOUT_MS = 90_000;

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
  // Head the way the target lies from the current focus: long pages (the admin's workspace list
  // grows with every run) can hold more than MAX_TABS controls between them the other way.
  // With nothing focused (say, the focused link left the page on navigation), Firefox starts Tab
  // from where that element was, which may be anywhere: take one step to find out.
  const nothingFocused = await page.evaluate(
    () => !document.activeElement || document.activeElement === document.body,
  );
  if (nothingFocused) await page.keyboard.press(backwards ? `Shift+${TAB}` : TAB);
  const precedes = await target
    .evaluate((el) => {
      const active = document.activeElement;
      if (!active || active === document.body) return false;
      return Boolean(el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING);
    })
    .catch(() => false);
  const first = precedes ? true : backwards;
  // Firefox doesn't wrap from the end of the page back to its start, so try the other way too.
  for (const reverse of [first, !first]) {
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

  // Invite someone: Settings, then Members under the workspace heading (feature 016).
  const nav = page.getByRole("navigation", { name: "Main" });
  await tabTo(page, page.getByRole("link", { name: "Settings", exact: true }));
  await page.keyboard.press("Enter");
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
  await arrowTo(page, "Account settings");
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
  // The account page's own control; the sidebar's bottom row has a compact one too.
  const themes = page.getByRole("main").getByRole("radiogroup", { name: "Theme" });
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

  // Search the admin's user list, under Settings → Deployment.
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

test("projects and tasks work from the keyboard alone (feature 003)", async ({
  page,
  browserName,
}, testInfo) => {
  TAB = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await signIn(page, ADMIN.email, ADMIN.password);
  const id = await openWorkspace(page, FIRST_WORKSPACE);
  const key = `K${unique(testInfo)
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(-4)
    .toUpperCase()}`;

  // Create a project.
  await settledGoto(page, `/workspace/${id}`);
  await tabTo(page, page.getByRole("button", { name: "Create project" }).first());
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  // The dialog moves focus into itself a moment after opening; typing before then can be lost.
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await tabTo(page, dialog.getByLabel("Name"));
  await page.keyboard.type("Keyboard project");
  await tabTo(page, dialog.getByLabel("Key"));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(key);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Keyboard project" })).toBeVisible();

  // Add two tasks from the column's "+", with "Create more" (feature 005).
  await tabTo(page, page.getByRole("button", { name: "Add a task to To Do" }));
  await page.keyboard.press("Enter");
  const newTask = page.getByRole("dialog", { name: `${key} › New task` });
  await expect(newTask.getByRole("textbox", { name: "Task title" })).toBeFocused();
  await page.keyboard.type("First");
  await tabTo(page, newTask.getByRole("checkbox", { name: "Create more" }));
  await page.keyboard.press("Space");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(newTask.getByText(`${key}-1 created.`)).toBeVisible();
  await expect(newTask.getByRole("textbox", { name: "Task title" })).toBeFocused();
  await page.keyboard.type("Second");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(newTask.getByText(`${key}-2 created.`)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(newTask).toHaveCount(0);
  // New tasks go to the top of the column.
  const todo = page.getByRole("list", { name: "To Do", exact: true });
  await expect(todo.getByRole("link")).toHaveText([
    new RegExp(`${key}-2 Second`),
    new RegExp(`${key}-1 First`),
  ]);

  // Move a card with the keyboard, once the board has settled after the adds.
  await page.waitForLoadState("networkidle");
  await tabTo(page, page.getByRole("button", { name: `Move ${key}-1` }));
  await page.keyboard.press("Space");
  await expect(page.getByText(/First is over To Do/)).toBeAttached();
  await afterPickup(page);
  await page.keyboard.press("ArrowUp");
  await expect(page.getByText("First is over To Do, position 1 of 2.")).toBeAttached();
  await page.keyboard.press("Space");
  await expect(page.getByText("First moved to To Do, position 1 of 2.")).toBeAttached();
  await expect(todo.getByRole("link")).toHaveText([
    new RegExp(`${key}-1 First`),
    new RegExp(`${key}-2 Second`),
  ]);

  // Open a card by Enter (no drag starts), change a chip, edit it, add and tick a subtask.
  const first = page.getByRole("link", { name: `${key}-1 First` });
  await tabTo(page, first);
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "First" });
  await expect(drawer).toBeVisible();
  // Enter on the card's link opened it; no drag was picked up.
  await expect(page.getByText(/Picked up/)).toHaveCount(0);
  await expect(drawer.getByRole("heading", { level: 2, name: "First" })).toBeVisible();
  await tabTo(page, drawer.getByRole("button", { name: "Priority: No priority" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "No priority" })).toBeVisible();
  // Typeahead highlights the item that starts with what's typed.
  await page.keyboard.press("m");
  await expect(page.getByRole("menuitemradio", { name: "Medium" })).toHaveAttribute(
    "data-highlighted",
  );
  // A person can't press Enter within the menu's 150 ms fade-in; Base UI drops a choice made then.
  const menu = page.getByRole("menu");
  await expect(menu).not.toHaveAttribute("data-starting-style");
  await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await page.keyboard.press("Enter");
  await expect(drawer.getByRole("button", { name: "Priority: Medium" })).toBeVisible();
  await tabTo(page, drawer.getByRole("button", { name: "Edit Title" }));
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("First, edited");
  await page.keyboard.press("Enter");
  await expect(drawer.getByRole("heading", { level: 2, name: "First, edited" })).toBeVisible();
  await tabTo(page, drawer.getByRole("button", { name: "Add a subtask" }));
  await page.keyboard.press("Enter");
  await expect(drawer.getByRole("textbox", { name: "Add a subtask" })).toBeFocused();
  await page.keyboard.type("A subtask");
  await page.keyboard.press("Enter");
  await expect(drawer.getByRole("link", { name: "A subtask" })).toBeVisible();
  await page.keyboard.press("Escape");
  await tabTo(page, drawer.getByRole("checkbox", { name: "Mark A subtask done" }));
  await page.keyboard.press("Space");
  await expect(drawer.getByRole("checkbox", { name: "Mark A subtask not done" })).toBeChecked();

  // Escape closes the drawer and focus goes back to the card; the board still drags by keyboard.
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("link", { name: `${key}-1 First, edited` })).toBeFocused();
  await page.waitForLoadState("networkidle");
  await tabTo(page, page.getByRole("button", { name: `Move ${key}-2` }));
  await page.keyboard.press("Space");
  await expect(page.getByText(/Second is over To Do/)).toBeAttached();
  await afterPickup(page);
  await page.keyboard.press("ArrowUp");
  await expect(page.getByText("Second is over To Do, position 1 of 2.")).toBeAttached();
  await page.keyboard.press("Space");
  await expect(todo.getByRole("link").first()).toHaveText(new RegExp(`${key}-2 Second`));
});

test("comments work from the keyboard alone (feature 004)", async ({
  page,
  browserName,
}, testInfo) => {
  TAB = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await signIn(page, ADMIN.email, ADMIN.password);
  const id = await openWorkspace(page, FIRST_WORKSPACE);
  const key = `C${unique(testInfo)
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(-4)
    .toUpperCase()}`;
  const headers = { origin: new URL(page.url()).origin };
  await page.request.post(`/api/workspaces/${id}/projects`, {
    data: { name: "Keyboard comments", key },
    headers,
  });
  await page.request.post(`/api/workspaces/${id}/projects/${key}/tasks`, {
    data: { title: "Talk about it" },
    headers,
  });
  await settledGoto(page, `/workspace/${id}/t/${key}-1`);
  const activity = page.getByRole("list", { name: "Activity", exact: true });

  // Post with a mention chosen by keyboard.
  const box = page.getByRole("combobox", { name: "Add a comment" });
  await tabTo(page, box);
  await page.keyboard.type("Over to @Ana");
  await expect(page.getByRole("option", { name: ADMIN.name })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("for review");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(activity.getByRole("link", { name: `@${ADMIN.name}` })).toBeVisible();
  await expect(activity.getByText("Posting…")).toHaveCount(0);

  // Edit it.
  await tabTo(page, activity.getByRole("button", { name: /Comment actions/ }), true);
  await page.keyboard.press("Enter");
  await arrowTo(page, "Edit");
  await page.keyboard.press("Enter");
  const edit = page.getByRole("combobox", { name: "Edit comment" });
  await expect(edit).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Over to the team");
  await tabTo(page, page.getByRole("button", { name: "Save", exact: true }));
  await page.keyboard.press("Enter");
  await expect(activity.getByText("Over to the team")).toBeVisible();

  // Delete it, confirming in the dialog.
  await tabTo(page, activity.getByRole("button", { name: /Comment actions/ }), true);
  await page.keyboard.press("Enter");
  await arrowTo(page, "Delete");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await tabTo(page, dialog.getByRole("button", { name: "Delete" }));
  await page.keyboard.press("Enter");
  await expect(activity.getByText("Comment deleted")).toBeVisible();

  // Filter with the arrow keys, once the deletion has settled.
  await page.waitForLoadState("networkidle");
  const all = page.getByRole("radio", { name: "All activity" });
  await tabTo(page, all, true);
  await expect(all).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Comments only" })).toBeChecked();
  await expect(activity.getByRole("listitem")).toHaveCount(1);
});

test("the inbox works from the keyboard alone (feature 006)", async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  TAB = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await signIn(page, ADMIN.email, ADMIN.password);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "KeyInbox");
  const base = `/api/workspaces/${m.workspaceId}`;
  const headers = sameOrigin(page);
  await m.page.request.post(`${base}/projects`, {
    data: { name: "Onboarding", key: "ONB" },
    headers: sameOrigin(m.page),
  });
  await m.page.request.post(`${base}/projects/ONB/tasks`, {
    data: { title: "Prepare laptop" },
    headers: sameOrigin(m.page),
  });
  const me = (await (await m.page.request.get("/api/me")).json()) as {
    user: { id: string; name: string };
  };
  await page.request.post(`${base}/tasks/ONB-1/comments`, {
    data: { body: `Look @[${me.user.name}](mention:${me.user.id})` },
    headers,
  });
  const p = m.page;
  await settledGoto(p, `/workspace/${m.workspaceId}`);
  const bell = p.getByRole("link", { name: "Notifications, 1 unread" });
  await expect(bell).toBeVisible({ timeout: 5_000 });
  await tabTo(p, bell);
  await p.keyboard.press("Enter");
  await expect(p.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
  const markRead = p.getByRole("button", { name: "Mark as read" });
  await tabTo(p, markRead);
  await p.keyboard.press("Enter");
  const markUnread = p.getByRole("button", { name: "Mark as unread" });
  await expect(markUnread).toBeFocused();
  await p.keyboard.press("Enter");
  const entry = p.getByRole("link", { name: /mentioned you in a comment/ });
  await tabTo(p, entry, true);
  await p.keyboard.press("Enter");
  await expect(p).toHaveURL(/\/t\/ONB-1/);
});

test("Admin → Email and the digest choice work from the keyboard alone (feature 007)", async ({
  page,
  browserName,
}) => {
  TAB = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  // Two long pages walked with Tab; WebKit's Option+Tab is slow per press.
  test.setTimeout(LONG_FLOW_TIMEOUT_MS);
  await signIn(page, ADMIN.email, ADMIN.password);
  // email.spec.ts set email up earlier in this project; a test needs only a saved setup.
  await settledGoto(page, "/settings/deployment/email");
  const fromName = page.getByLabel("From name");
  await tabTo(page, fromName);
  await expectFocusRing(page);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("PPM keyboard");
  await tabTo(page, page.getByRole("button", { name: "Save", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^(Email setup saved\.|Saved\. Send a test email)/)).toBeVisible();
  await tabTo(page, page.getByRole("button", { name: "Send test email" }));
  await expectFocusRing(page);
  await page.keyboard.press("Enter");
  await expect(
    page.getByText(`Test email sent to ${ADMIN.email}. Check your inbox.`),
  ).toBeVisible();

  // Profile → Email digest: the radio group moves with the arrow keys and saves at once.
  await settledGoto(page, "/settings/account");
  const group = page.getByRole("radiogroup", { name: "Email digest" });
  const daily = group.getByRole("radio", { name: "Daily" });
  const weekly = group.getByRole("radio", { name: "Weekly" });
  await expect(daily).toBeChecked();
  await tabTo(page, daily);
  await expectFocusRing(page);
  await page.keyboard.press("ArrowRight");
  await expect(weekly).toBeChecked();
  await expect(page.getByText(/^Next digest: \S+ at 08:00$/)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(daily).toBeChecked();
});
