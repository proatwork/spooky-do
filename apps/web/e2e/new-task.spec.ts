/**
 * Feature 005 User Story 2 (quickstart 8–10): a task created from a column's "+" with every
 * property in one write, three in a row with "Create more", and the dialog's limits.
 */
import { expect, test } from "@playwright/test";
import {
  expectOnlySameOrigin,
  newMemberInNewWorkspace,
  recordRequests,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
} from "./support";

test("tasks are created from the column's + with all their properties", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "NewTask");
  const live = m.page;
  recordRequests(live);
  const base = `/api/workspaces/${m.workspaceId}`;
  const created = await live.request.post(`${base}/projects`, {
    data: { name: "Onboarding", key: "ONB" },
    headers: sameOrigin(live),
  });
  expect(created.status()).toBe(201);
  await live.request.post(`${base}/projects/ONB/tasks`, {
    data: { title: "Already here", columnId: "wfc_in_progress" },
    headers: sameOrigin(live),
  });
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  const inProgress = live.getByRole("list", { name: "In Progress", exact: true });

  // 8. Every property, Ctrl/Cmd+Enter, at the top of In Progress, one "created" entry.
  await live.getByRole("button", { name: "Add a task to In Progress" }).click();
  const dialog = live.getByRole("dialog", { name: "ONB › New task" });
  const title = dialog.getByRole("textbox", { name: "Task title" });
  await expect(title).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Status: In Progress" })).toBeVisible();
  await title.fill("Order a bag");
  await dialog.getByRole("textbox", { name: "Description" }).fill("A **sturdy** one");
  await dialog.getByRole("button", { name: "Priority: No priority" }).click();
  await live.getByRole("menuitemradio", { name: "High" }).click();
  await dialog.getByRole("button", { name: "Assignees: Unassigned" }).click();
  await live.getByRole("option", { name: m.name }).click();
  await live.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Due date: No due date" }).click();
  await live.getByLabel("Due date", { exact: true }).fill("2099-12-04");
  await live.keyboard.press("Escape");
  await title.press("ControlOrMeta+Enter");
  await expect(dialog).toHaveCount(0);
  await expect(inProgress.getByRole("link")).toHaveText([
    /ONB-2 Order a bag/,
    /ONB-1 Already here/,
  ]);
  await inProgress.getByRole("link", { name: /ONB-2 Order a bag/ }).click();
  const drawer = live.getByRole("dialog", { name: "Order a bag" });
  await expect(drawer.getByRole("button", { name: "Priority: High" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: `Assignees: ${m.name}` })).toBeVisible();
  await expect(drawer.getByRole("button", { name: /^Due date: .*4/ })).toBeVisible();
  await expect(drawer.locator("strong", { hasText: "sturdy" })).toBeVisible();
  const timeline = drawer.getByRole("list", { name: "Activity", exact: true });
  await expect(timeline.getByRole("listitem")).toHaveCount(1);
  await expect(timeline.getByRole("listitem")).toContainText(`${m.name} created this task`);
  await live.keyboard.press("Escape");

  // 9. Three in a row with "Create more": the chips stay, the words go.
  await live.getByRole("button", { name: "Add a task to To Do" }).click();
  await expect(title).toBeFocused();
  await dialog.getByRole("checkbox", { name: "Create more" }).check();
  await dialog.getByRole("button", { name: "Priority: No priority" }).click();
  await live.getByRole("menuitemradio", { name: "Low" }).click();
  for (const [i, name] of ["Book desk", "Order badge", "Set up mail"].entries()) {
    await title.fill(name);
    await dialog.getByRole("button", { name: "Create task" }).click();
    await expect(dialog.getByText(`ONB-${i + 3} created.`)).toBeVisible();
    await expect(title).toHaveValue("");
    await expect(title).toBeFocused();
    await expect(dialog.getByRole("button", { name: "Priority: Low" })).toBeVisible();
  }
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(live.getByRole("list", { name: "To Do", exact: true }).getByRole("link")).toHaveText(
    [/ONB-5 Set up mail/, /ONB-4 Order badge/, /ONB-3 Book desk/],
  );

  // 10. The limits: no title, and leaving with text typed asks first.
  await live.getByRole("button", { name: "Add a task to Done" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Create more" })).toBeChecked();
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog.getByText("Give the task a title.")).toBeVisible();
  await title.fill("x".repeat(301));
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog.getByText("Titles can be up to 300 characters.")).toBeVisible();
  await title.fill("Half a thought");
  await live.keyboard.press("Escape");
  const ask = live.getByRole("alertdialog", {
    name: "Discard this task? What you've typed will be lost.",
  });
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(title).toHaveValue("Half a thought");
  await live.keyboard.press("Escape");
  await ask.getByRole("button", { name: "Discard" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(live.getByRole("link", { name: /Half a thought/ })).toHaveCount(0);
  expectOnlySameOrigin(live);
  await m.context.close();
});
