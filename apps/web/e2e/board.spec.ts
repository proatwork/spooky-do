/**
 * Feature 003 User Story 1 (quickstart scenarios 1–4): create a project, track tasks on its board,
 * move them by pointer and by keyboard, and see the same board after a reload.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  addTaskToColumn,
  afterPickup,
  newMemberInNewWorkspace,
  sameOrigin,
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

  await addTaskToColumn(live, "To Do", "Prepare laptop");
  await addTaskToColumn(live, "To Do", "Write welcome email");
  await addTaskToColumn(live, "To Do", "Book desk");
  // New tasks go to the top of their column (feature 005 FR-016).
  await expect(column(live, "To Do").getByRole("link")).toHaveText([
    /ONB-3 Book desk/,
    /ONB-2 Write welcome email/,
    /ONB-1 Prepare laptop/,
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

  // Move ONB-2 to the top of To Do with the keyboard.
  await live.getByRole("button", { name: "Move ONB-2" }).focus();
  await live.keyboard.press("Space");
  await expect(live.getByText(/Write welcome email is over To Do/)).toBeAttached();
  await afterPickup(live);
  await live.keyboard.press("ArrowUp");
  await expect(
    live.getByText("Write welcome email is over To Do, position 1 of 2."),
  ).toBeAttached();
  await live.keyboard.press("Space");
  await expect(
    live.getByText("Write welcome email moved to To Do, position 1 of 2."),
  ).toBeAttached();
  await expect(column(live, "To Do").getByRole("link")).toHaveText([
    /ONB-2 Write welcome email/,
    /ONB-3 Book desk/,
  ]);

  await settledReload(live);
  await expect(column(live, "To Do").getByRole("link")).toHaveText([
    /ONB-2 Write welcome email/,
    /ONB-3 Book desk/,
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

test("a new project's board reads at a glance (feature 005 quickstart 11)", async ({
  page,
  browser,
}, testInfo) => {
  const m = await member(browser, page, testInfo);
  const live = m.page;
  const base = `/api/workspaces/${m.workspaceId}`;
  const post = async (path: string, data: unknown) => {
    const res = await live.request.post(`${base}${path}`, { data, headers: sameOrigin(live) });
    expect(res.status(), await res.text()).toBeLessThan(300);
    return (await res.json()) as { task: { ref: string } };
  };
  await post("/projects", { name: "Glance", key: "GLA" });
  const { task: top } = await post("/projects/GLA/tasks", { title: "Prepare laptop" });
  const { task: mid } = await post("/projects/GLA/tasks", {
    title: "Install software",
    parent: top.ref,
  });
  const { task: vpn } = await post("/projects/GLA/tasks", {
    title: "Install VPN",
    parent: mid.ref,
  });
  const { task: deep } = await post("/projects/GLA/tasks", {
    title: "Configure VPN",
    parent: vpn.ref,
  });
  await settledGoto(live, `/workspace/${m.workspaceId}/p/GLA/board`);

  // New projects show subtasks as their own cards, each with where it sits.
  const todo = column(live, "To Do");
  await expect(todo.getByRole("link")).toHaveCount(4);
  const midCard = todo.getByRole("listitem").filter({ has: card(live, mid.ref) });
  await expect(midCard).toContainText("Prepare laptop");
  // Three ancestors: the short form, until the card has keyboard focus; then the full chain.
  const deepCard = todo.getByRole("listitem").filter({ has: card(live, deep.ref) });
  const short = deepCard.getByText("Prepare laptop › … › Install VPN");
  const full = deepCard.getByText("Prepare laptop › Install software › Install VPN");
  await expect(short).toBeVisible();
  const width = async () => (await full.boundingBox())?.width ?? 0;
  expect(await width()).toBeLessThanOrEqual(1);
  await card(live, deep.ref).focus();
  await expect(short).toBeHidden();
  await expect.poll(width).toBeGreaterThan(50);

  // The header counts follow this person's create, move and archive.
  const heading = (name: string) =>
    live.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) });
  await expect(heading("To Do")).toContainText("4 tasks");
  await addTaskToColumn(live, "To Do", "Book desk");
  await expect(heading("To Do")).toContainText("5 tasks");
  await live
    .getByRole("listitem")
    .filter({ has: card(live, top.ref) })
    .getByRole("button", {
      name: "Task actions",
    })
    .click();
  await live.getByRole("menuitem", { name: "Move to…" }).click();
  const move = live.getByRole("dialog");
  await move.getByLabel("Column").selectOption({ label: "Done" });
  await move.getByRole("button", { name: "Move" }).click();
  await expect(live.getByRole("dialog")).toContainText("still has 3 open subtasks");
  await live.getByRole("button", { name: "Move anyway" }).click();
  await expect(heading("Done")).toContainText("1 task");
  await expect(heading("To Do")).toContainText("4 tasks");
  // Archived from the card's own menu.
  await live
    .getByRole("listitem")
    .filter({ has: card(live, deep.ref) })
    .getByRole("button", { name: "Task actions" })
    .click();
  await live.getByRole("menuitem", { name: "Archive" }).click();
  await live.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(heading("To Do")).toContainText("3 tasks");

  // At phone width the columns scroll sideways without widening the page.
  await live.setViewportSize({ width: 375, height: 740 });
  const page375 = await live.evaluate(() => document.documentElement.scrollWidth);
  expect(page375).toBeLessThanOrEqual(375);
  const scroller = live.getByRole("region", { name: "Board" }).locator(".overflow-x-auto");
  expect(
    await scroller.evaluate((el) => el.scrollWidth > el.clientWidth),
    "the columns scroll sideways",
  ).toBe(true);
  await m.context.close();
});
