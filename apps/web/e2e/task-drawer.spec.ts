/**
 * Feature 005 User Story 1 (quickstart 1–7 and 5a): the task drawer over the board, the list and
 * Activity; closing it three ways and with Back; old task links and copied drawer links; the full
 * page with its Properties panel; read-only drawers; nothing fetched from other sites.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  expectOnlySameOrigin,
  INVITEE_PASSWORD,
  newMemberInNewWorkspace,
  recordRequests,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
} from "./support";

async function api(page: Page, path: string, data: unknown, method: "post" | "patch" = "post") {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as { task: { ref: string } };
}

const PHONE = { width: 375, height: 740 };

test("tasks open in the drawer and on their full page", async ({ page, browser }, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Drawer");
  const live = m.page;
  recordRequests(live);
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(live, `${base}/projects`, { name: "Onboarding", key: "ONB" });
  const { task: top } = await api(live, `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  const { task: sub } = await api(live, `${base}/projects/ONB/tasks`, {
    title: "Order hardware",
    parent: top.ref,
  });
  const board = `/workspace/${m.workspaceId}/p/ONB/board`;

  // 1. Open in place: the board stays behind the drawer, the address names the task.
  await settledGoto(live, board);
  const card = live.getByRole("link", { name: `${top.ref} Prepare laptop` });
  await card.click();
  await expect(live).toHaveURL(`${board}?task=${top.ref}`);
  const drawer = live.getByRole("dialog", { name: "Prepare laptop" });
  await expect(drawer.getByRole("heading", { level: 2, name: "Prepare laptop" })).toBeVisible();
  // The modal drawer hides the board from assistive tech, but it stays on the page.
  await expect(
    live.getByRole("heading", { level: 1, name: "Onboarding", includeHidden: true }),
  ).toBeAttached();

  // 3. Close with Escape, Close task and a click outside; focus returns to the card.
  await live.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(live).toHaveURL(board);
  await expect(card).toBeFocused();
  await card.click();
  await drawer.getByRole("button", { name: "Close task" }).click();
  await expect(drawer).toHaveCount(0);
  await card.click();
  await expect(drawer).toBeVisible();
  await live.mouse.click(20, 300);
  await expect(drawer).toHaveCount(0);
  // Back closes it and never leaves the board.
  await card.click();
  await expect(drawer).toBeVisible();
  await live.goBack();
  await expect(drawer).toHaveCount(0);
  await expect(live).toHaveURL(board);

  // A reload reopens it (FR-004).
  await settledGoto(live, `${board}?task=${top.ref}`);
  await live.reload();
  await expect(drawer).toBeVisible();

  // 5. A subtask's drawer names its parent; the parent opens its full page; Back returns.
  await settledGoto(live, `${board}?task=${sub.ref}`);
  const subDrawer = live.getByRole("dialog", { name: "Order hardware" });
  await expect(subDrawer.getByText("Subtask of Prepare laptop")).toBeVisible();
  await subDrawer.getByText("Subtask of Prepare laptop").getByRole("link").click();
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/t/${top.ref}`);
  await expect(live.getByRole("heading", { level: 1, name: "Prepare laptop" })).toBeVisible();
  await live.goBack();
  await expect(subDrawer).toBeVisible();

  // 5a. Open full page: breadcrumb, Properties on the right; a change there sticks.
  await subDrawer.getByRole("link", { name: "Open full page" }).click();
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/t/${sub.ref}`);
  await expect(live.getByRole("navigation", { name: "Breadcrumb" })).toHaveText(
    `Onboarding/${sub.ref}`,
  );
  const panel = live.getByRole("region", { name: "Properties" });
  await panel.getByRole("button", { name: "Priority: No priority" }).click();
  await live.getByRole("menuitemradio", { name: "Medium" }).click();
  await expect(panel.getByRole("button", { name: "Priority: Medium" })).toBeVisible();
  await live.reload();
  await expect(panel.getByRole("button", { name: "Priority: Medium" })).toBeVisible();
  const title = live.getByRole("heading", { level: 1, name: "Order hardware" });
  const description = live.getByRole("region", { name: "Description" });
  const wide = { panel: await panel.boundingBox(), title: await title.boundingBox() };
  expect(wide.panel?.x).toBeGreaterThan((wide.title?.x ?? 0) + (wide.title?.width ?? 0) - 1);
  // At phone width the panel sits between the title and the description.
  await live.setViewportSize(PHONE);
  const narrow = {
    title: await title.boundingBox(),
    panel: await panel.boundingBox(),
    description: await description.boundingBox(),
  };
  expect(narrow.panel?.y).toBeGreaterThan(narrow.title?.y ?? 0);
  expect(narrow.description?.y).toBeGreaterThan(narrow.panel?.y ?? 0);

  // At phone width the drawer takes the whole screen, with Close task in reach.
  await settledGoto(live, `${board}?task=${top.ref}`);
  const box = await drawer.boundingBox();
  expect(box?.width).toBe(PHONE.width);
  await expect(drawer.getByRole("button", { name: "Close task" })).toBeInViewport();
  await live.setViewportSize({ width: 1280, height: 800 });

  // 6. The list and Activity open the same drawer over themselves.
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/list`);
  await live.getByRole("link", { name: `${top.ref} Prepare laptop` }).click();
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/p/ONB/list?task=${top.ref}`);
  await expect(drawer).toBeVisible();
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/activity`);
  await live
    .getByRole("list", { name: "Project activity" })
    .getByRole("link", { name: `${sub.ref} Order hardware` })
    .first()
    .click();
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/p/ONB/activity?task=${sub.ref}`);
  await expect(subDrawer).toBeVisible();
  expectOnlySameOrigin(live);

  // 4. Links, signed out then in: an old task link opens the full page, a drawer link the board.
  for (const [link, expectation] of [
    [`/workspace/${m.workspaceId}/t/${top.ref}`, "page"],
    [`${board}?task=${top.ref}`, "drawer"],
  ] as const) {
    const other = await browser.newContext();
    const visitor = await other.newPage();
    await visitor.goto(link);
    await expect(visitor).toHaveURL(/\/sign-in/);
    await visitor.getByLabel("Email", { exact: true }).fill(m.email);
    await visitor.getByLabel("Password", { exact: true }).fill(INVITEE_PASSWORD);
    await visitor.getByRole("button", { name: "Sign in" }).click();
    if (expectation === "page") {
      await expect(
        visitor.getByRole("heading", { level: 1, name: "Prepare laptop" }),
      ).toBeVisible();
    } else {
      await expect(visitor.getByRole("dialog", { name: "Prepare laptop" })).toBeVisible();
      await expect(
        visitor.getByRole("heading", { level: 1, name: "Onboarding", includeHidden: true }),
      ).toBeAttached();
    }
    await other.close();
  }

  // 7. Read-only: an archived task, then as a Viewer.
  await api(live, `${base}/tasks/${sub.ref}/archive`, {});
  await settledGoto(live, `${board}?task=${sub.ref}`);
  await expect(subDrawer.getByText("This task is archived, so comments are closed.")).toBeVisible();
  await expect(subDrawer.getByRole("button", { name: "Edit Title" })).toHaveCount(0);
  const me = (await (await live.request.get("/api/me")).json()) as { user: { id: string } };
  const demoted = await page.request.patch(`${base}/members/${me.user.id}`, {
    data: { role: "viewer" },
    headers: sameOrigin(page),
  });
  expect(demoted.status()).toBeLessThan(300);
  await settledGoto(live, `${board}?task=${top.ref}`);
  await expect(
    drawer.getByText("You're a Viewer here, so you can see tasks but not change them."),
  ).toBeVisible();
  await expect(drawer.getByRole("button", { name: /^Priority:/ })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "Archive" })).toHaveCount(0);
  await m.context.close();
});
