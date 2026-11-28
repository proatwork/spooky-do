/**
 * Feature 003 User Story 2 (quickstart scenarios 5–7): edit a task in place, open its link
 * through sign-in, and see a failed save go back.
 */
import { expect, test } from "@playwright/test";
import {
  INVITEE_PASSWORD,
  newMemberInNewWorkspace,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
} from "./support";

test("a task is edited in place, linked, and reverts when a save fails", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Detail");
  const live = m.page;
  const created = await live.request.post(`/api/workspaces/${m.workspaceId}/projects`, {
    data: { name: "Onboarding", key: "ONB" },
    headers: sameOrigin(live),
  });
  expect(created.status()).toBe(201);
  const task = await live.request.post(`/api/workspaces/${m.workspaceId}/projects/ONB/tasks`, {
    data: { title: "Prepare laptop" },
    headers: sameOrigin(live),
  });
  expect(task.status()).toBe(201);

  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  await live.getByRole("link", { name: "ONB-1 Prepare laptop" }).click();
  // Feature 005: the card opens the task in the drawer over the board.
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/p/ONB/board?task=ONB-1`);
  const drawer = live.getByRole("dialog", { name: "Prepare laptop" });
  await expect(drawer.getByRole("heading", { level: 2, name: "Prepare laptop" })).toBeVisible();

  // Every field, in place.
  await drawer.getByRole("button", { name: "Edit Description" }).click();
  await drawer.getByRole("textbox", { name: "Description" }).fill("**Order** it today");
  await drawer.getByRole("heading", { level: 2, name: "Prepare laptop" }).click();
  await expect(drawer.locator("strong", { hasText: "Order" })).toBeVisible();
  await drawer.getByRole("button", { name: "Priority: No priority" }).click();
  await live.getByRole("menuitemradio", { name: "High" }).click();
  await expect(drawer.getByRole("button", { name: "Priority: High" })).toBeVisible();
  await drawer.getByRole("button", { name: "Due date: No due date" }).click();
  await live.getByLabel("Due date", { exact: true }).fill("2020-01-15");
  await live.keyboard.press("Escape");
  await expect(drawer.getByText("Overdue")).toBeVisible();
  await drawer.getByRole("button", { name: "Assignees: Unassigned" }).click();
  await live.getByRole("option", { name: m.name }).click();
  await live.keyboard.press("Escape");
  await expect(drawer.getByRole("button", { name: `Assignees: ${m.name}` })).toBeVisible();
  // The card behind the drawer follows.
  await expect(
    live.getByRole("list", { name: "To Do", exact: true, includeHidden: true }).getByTitle("High"),
  ).toBeAttached();

  // A reload reopens the drawer with what was saved (FR-004).
  await live.reload();
  const again = live.getByRole("dialog", { name: "Prepare laptop" });
  await expect(again.getByRole("button", { name: "Priority: High" })).toBeVisible();
  await expect(again.getByRole("button", { name: /^Due date: .*15/ })).toBeVisible();
  await expect(again.locator("strong", { hasText: "Order" })).toBeVisible();

  // The task's own link survives signing in and opens its full page.
  const link = new URL(`/workspace/${m.workspaceId}/t/ONB-1`, live.url()).toString();
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await visitor.goto(link);
  await expect(visitor).toHaveURL(/\/sign-in/);
  await visitor.getByLabel("Email", { exact: true }).fill(m.email);
  await visitor.getByLabel("Password", { exact: true }).fill(INVITEE_PASSWORD);
  await visitor.getByRole("button", { name: "Sign in" }).click();
  await expect(visitor).toHaveURL(link);
  await expect(visitor.getByRole("heading", { level: 1, name: "Prepare laptop" })).toBeVisible();
  await other.close();

  // A failed save goes back.
  await live.context().setOffline(true);
  await again.getByRole("button", { name: "Priority: High" }).click();
  await live.getByRole("menuitemradio", { name: "Urgent" }).click();
  await expect(
    again.getByText("We couldn't save that change, so it's back to how it was. Try again."),
  ).toBeVisible();
  await expect(again.getByRole("button", { name: "Priority: High" })).toBeVisible();
  await live.context().setOffline(false);
  await m.context.close();
});
