/**
 * Feature 002 User Story 1: the sidebar shell for a member and a deployment admin, the drawer on
 * a phone, 001's links, and no sideways scrolling at 320 px (FR-001–FR-007, SC-007).
 */
import { expect, type Page, test } from "@playwright/test";
import {
  FIRST_WORKSPACE,
  newMemberInNewWorkspace,
  openWorkspace,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
} from "./support";

const ADMIN_PAGES = [
  "Workspaces",
  "Users",
  "Sign-in methods",
  "Email",
  "Company domains",
  "Audit log",
];
const PHONE = { width: 375, height: 800 };
const NARROWEST = { width: 320, height: 720 };

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollWidth - el.clientWidth;
  });
  expect(overflow, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(0);
}

test("a member finds every page from the sidebar, with no Admin entry", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const member = await newMemberInNewWorkspace(browser, page, testInfo, "Shell");
  const live = member.page;

  await expect(nav(live).getByRole("link")).toHaveText(["Home", "My tasks", "Members"]);
  await expect(nav(live).getByRole("link", { name: "Home" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(live.getByRole("link", { name: "Admin" })).toHaveCount(0);

  await nav(live).getByRole("link", { name: "Members" }).click();
  await expect(live).toHaveURL(`/workspace/${member.workspaceId}/members`);
  await expect(nav(live).getByRole("link", { name: "Members" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await live.getByRole("button", { name: "Account menu" }).click();
  await live.getByRole("menuitem", { name: "Profile" }).click();
  await expect(live.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();
  await member.context.close();
});

test("a deployment admin swaps to Admin and back", async ({ page }) => {
  await signInAsAdmin(page);
  const workspaceId = await openWorkspace(page, FIRST_WORKSPACE);

  await nav(page).getByRole("link", { name: "Admin" }).click();
  await expect(page).toHaveURL("/admin/workspaces");
  await expect(nav(page).getByRole("link")).toHaveText([
    `Back to ${FIRST_WORKSPACE}`,
    ...ADMIN_PAGES,
  ]);
  await nav(page).getByRole("link", { name: "Users" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();

  await nav(page)
    .getByRole("link", { name: `Back to ${FIRST_WORKSPACE}` })
    .click();
  await expect(page).toHaveURL(`/workspace/${workspaceId}`);
  await expect(nav(page).getByRole("link", { name: "Members" })).toBeVisible();
});

test("on a phone the sidebar is a drawer", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await signInAsAdmin(page);
  await expect(nav(page)).toHaveCount(0);
  const open = page.getByRole("button", { name: "Open menu" });

  await open.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("navigation", { name: "Main" })).toBeVisible();
  await drawer.getByRole("link", { name: "Members" }).click();
  await expect(page).toHaveURL(/\/workspace\/[^/]+\/members$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await open.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("001 links open the same pages inside the shell", async ({ page }) => {
  await signInAsAdmin(page);
  const id = await openWorkspace(page, FIRST_WORKSPACE);
  for (const path of [`/workspace/${id}/members`, `/workspace/${id}/settings`, "/profile"]) {
    await settledGoto(page, path);
    await expect(page).toHaveURL(path);
    await expect(nav(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  }
  await settledGoto(page, "/admin/users");
  await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();
});

test("no page scrolls sideways at 320 px (SC-007)", async ({ page }) => {
  await page.setViewportSize(NARROWEST);
  await settledGoto(page, "/sign-in");
  await noSidewaysScroll(page);
  await signInAsAdmin(page);
  const id = await openWorkspaceOnPhone(page);
  for (const path of [
    `/workspace/${id}`,
    `/workspace/${id}/members`,
    `/workspace/${id}/settings`,
    `/workspace/${id}/audit`,
    "/profile",
    "/admin/workspaces",
    "/admin/users",
    "/admin/sign-in",
    "/admin/domains",
    "/admin/audit",
  ]) {
    await settledGoto(page, path);
    await page.waitForLoadState("networkidle");
    await noSidewaysScroll(page);
  }
});

/** The workspace id the admin lands in; on a phone the switcher sits in the drawer. */
async function openWorkspaceOnPhone(page: Page): Promise<string> {
  await page.waitForURL(/\/workspace\//);
  return new URL(page.url()).pathname.split("/")[2] as string;
}

test("the sidebar's groups, projects and the project header (feature 005 quickstart 13)", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Groups");
  const live = m.page;
  const base = `/api/workspaces/${m.workspaceId}`;
  for (const [name, key] of [
    ["Onboarding", "ONB"],
    ["Hiring", "HIR"],
  ]) {
    const res = await live.request.post(`${base}/projects`, {
      data: { name, key },
      headers: sameOrigin(live),
    });
    expect(res.status()).toBe(201);
  }
  const task = await live.request.post(`${base}/projects/ONB/tasks`, {
    data: { title: "Prepare laptop" },
    headers: sameOrigin(live),
  });
  expect(task.status()).toBe(201);

  // Groups stay as they were left, across a reload.
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  const sidebar = nav(live);
  const projects = sidebar.getByRole("list", { name: "Projects" });
  await expect(projects.getByRole("link", { name: "Onboarding" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await sidebar.getByRole("button", { name: "Collapse Overview" }).click();
  await sidebar.getByRole("button", { name: "Collapse Projects" }).click();
  await live.reload();
  await expect(sidebar.getByRole("button", { name: "Expand Overview" })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Expand Projects" })).toBeVisible();
  await expect(projects).toHaveCount(0);
  await sidebar.getByRole("button", { name: "Expand Projects" }).click();
  await sidebar.getByRole("button", { name: "Expand Overview" }).click();

  // The project header's tabs switch views, the current one marked.
  const views = live.getByRole("navigation", { name: "Views" });
  await views.getByRole("link", { name: "List" }).click();
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/p/ONB/list`);
  await expect(views.getByRole("link", { name: "List" })).toHaveAttribute("aria-current", "page");
  await expect(live.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Onboarding");

  // From a task's full page, another project is one click away. (The drawer is modal, as the
  // owner chose: behind it, the sidebar is dimmed and a click outside closes the drawer first.)
  await settledGoto(live, `/workspace/${m.workspaceId}/t/ONB-1`);
  await expect(projects.getByRole("link", { name: "Onboarding" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await projects.getByRole("link", { name: "Hiring" }).click();
  await expect(live.getByRole("heading", { level: 1, name: "Hiring" })).toBeVisible();

  // On a phone the sidebar is still 002's drawer, with both groups.
  await live.setViewportSize(PHONE);
  await live.getByRole("button", { name: "Open menu" }).click();
  const menu = live.getByRole("dialog");
  await expect(menu.getByRole("button", { name: "Collapse Overview" })).toBeVisible();
  await expect(menu.getByRole("list", { name: "Projects" })).toBeVisible();
  await m.context.close();
});
