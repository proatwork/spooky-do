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
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/t/ONB-1`);
  await expect(live.getByRole("heading", { level: 1, name: "Prepare laptop" })).toBeVisible();

  // Every field, in place.
  await live.getByRole("button", { name: "Edit Description" }).click();
  await live.getByRole("textbox", { name: "Description" }).fill("**Order** it today");
  await live.getByRole("heading", { level: 1 }).click();
  await expect(live.locator("strong", { hasText: "Order" })).toBeVisible();
  await live.getByLabel("Priority").selectOption("high");
  await live.getByLabel("Due date").fill("2020-01-15");
  await expect(live.getByText("Overdue").first()).toBeVisible();
  await live.getByRole("button", { name: "Assignees" }).click();
  await live.getByRole("option", { name: m.name }).click();
  await live.keyboard.press("Escape");
  await expect(live.getByRole("button", { name: "Assignees" })).toContainText(m.name);

  await live.reload();
  await expect(live.getByLabel("Priority")).toHaveValue("high");
  await expect(live.getByLabel("Due date")).toHaveValue("2020-01-15");
  await expect(live.locator("strong", { hasText: "Order" })).toBeVisible();

  // The link survives signing in.
  const link = live.url();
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
  await live.getByLabel("Priority").selectOption("urgent");
  await expect(live.getByLabel("Priority")).toHaveValue("high");
  await live.context().setOffline(false);
  await m.context.close();
});
