/**
 * Feature 003 User Story 1 (quickstart scenarios 1–4): create a project, track tasks on its board,
 * move them by pointer and by keyboard, and see the same board after a reload.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  afterPickup,
  newMemberInNewWorkspace,
  settledGoto,
  settledReload,
  signInAsAdmin,
} from "./support";

const column = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const card = (page: Page, ref: string) => page.getByRole("link", { name: new RegExp(`^${ref} `) });

async function member(
  browser: import("@playwright/test").Browser,
  page: Page,
  testInfo: import("@playwright/test").TestInfo,
) {
  await signInAsAdmin(page);
  return newMemberInNewWorkspace(browser, page, testInfo, "Board");
}

async function createProject(page: Page, name: string, key: string) {
  await page.getByRole("button", { name: "Create project" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Key").fill(key);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function addTask(page: Page, columnName: string, title: string) {
  const input = page.getByLabel(`New task in ${columnName}`);
  await input.fill(title);
  await input.press("Enter");
  await expect(page.getByRole("link", { name: new RegExp(` ${title}$`) })).toBeVisible();
}

test("a member creates a project and works its board", async ({ page, browser }, testInfo) => {
  const m = await member(browser, page, testInfo);
  const live = m.page;
  await settledGoto(live, `/workspace/${m.workspaceId}`);
  await expect(live.getByRole("heading", { name: "No projects yet." })).toBeVisible();

  await createProject(live, "Onboarding", "ONB");
  for (const name of ["To Do", "In Progress", "Done"])
    await expect(column(live, name)).toBeVisible();
  await expect(
    live.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Onboarding" }),
  ).toHaveAttribute("aria-current", "page");

  await addTask(live, "To Do", "Prepare laptop");
  await addTask(live, "To Do", "Write welcome email");
  await addTask(live, "To Do", "Book desk");
  await expect(column(live, "To Do").getByRole("link")).toHaveText([
    /ONB-1 Prepare laptop/,
    /ONB-2 Write welcome email/,
    /ONB-3 Book desk/,
  ]);

  // Drag ONB-1 to In Progress with the pointer.
  const from = await card(live, "ONB-1").boundingBox();
  const to = await column(live, "In Progress").boundingBox();
  if (!from || !to) throw new Error("No layout");
  await live.mouse.move(from.x + from.width / 2, from.y + 10);
  await live.mouse.down();
  await live.mouse.move(from.x + from.width / 2 + 20, from.y + 20, { steps: 5 });
  await live.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 15 });
  await live.mouse.up();
  await expect(column(live, "In Progress").getByRole("link")).toHaveText([/ONB-1 Prepare laptop/]);
  await live.waitForLoadState("networkidle");

  // Move ONB-3 to the top of To Do with "Move to…" is a column move; reorder with the keyboard.
  await live.getByRole("button", { name: "Move ONB-3" }).focus();
  await live.keyboard.press("Space");
  await expect(live.getByText(/Book desk is over To Do/)).toBeAttached();
  await afterPickup(live);
  await live.keyboard.press("ArrowUp");
  await expect(live.getByText("Book desk is over To Do, position 1 of 2.")).toBeAttached();
  await live.keyboard.press("Space");
  await expect(live.getByText("Book desk moved to To Do, position 1 of 2.")).toBeAttached();
  await expect(column(live, "To Do").getByRole("link")).toHaveText([
    /ONB-3 Book desk/,
    /ONB-2 Write welcome email/,
  ]);

  await settledReload(live);
  await expect(column(live, "To Do").getByRole("link")).toHaveText([
    /ONB-3 Book desk/,
    /ONB-2 Write welcome email/,
  ]);
  await expect(column(live, "In Progress").getByRole("link")).toHaveText([/ONB-1 Prepare laptop/]);
  await m.context.close();
});

test("project keys follow the rules and stay unique", async ({ page, browser }, testInfo) => {
  const m = await member(browser, page, testInfo);
  const live = m.page;
  await settledGoto(live, `/workspace/${m.workspaceId}`);
  await createProject(live, "Onboarding", "ONB");
  await settledGoto(live, `/workspace/${m.workspaceId}`);
  await live.getByRole("button", { name: "Create project" }).click();
  const dialog = live.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Other");
  for (const key of ["1AB", "TOOLONG"]) {
    await dialog.getByLabel("Key").fill(key);
    await dialog.getByRole("button", { name: "Create project" }).click();
    await expect(
      dialog.getByText("Use 2 to 6 capital letters or digits, starting with a letter."),
    ).toBeVisible();
  }
  await dialog.getByLabel("Key").fill("ONB");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(
    dialog.getByText("ONB is already used by Onboarding in this workspace."),
  ).toBeVisible();
  await m.context.close();
});
