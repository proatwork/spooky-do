/**
 * Feature 003 User Story 3 (quickstart scenarios 8–12): five levels, the breadcrumb, cycles,
 * progress and finishing a parent, the list tree, and subtasks on the board.
 */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

async function api(page: Page, path: string, data: unknown) {
  const res = await page.request.post(path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as { task: { ref: string } };
}

test("subtasks nest five deep, move safely, and count toward progress", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Subtasks");
  const live = m.page;
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(live, `${base}/projects`, { name: "Onboarding", key: "ONB" });
  // New projects show subtasks on the board (feature 005); this one starts without, to check both.
  const off = await live.request.patch(`${base}/projects/ONB`, {
    data: { showSubtasksOnBoard: false },
    headers: sameOrigin(live),
  });
  expect(off.status()).toBe(200);
  const refs: string[] = [];
  for (let level = 1; level <= 5; level++) {
    const { task } = await api(live, `${base}/projects/ONB/tasks`, {
      title: `Level ${level}`,
      ...(refs.length ? { parent: refs.at(-1) } : {}),
    });
    refs.push(task.ref);
  }

  // The deepest task: its parent, the path back to the top, and no sixth level.
  await settledGoto(live, `/workspace/${m.workspaceId}/t/${refs[4]}`);
  await expect(live.getByText("Subtask of Level 4")).toBeVisible();
  const path = live.getByRole("navigation", { name: "Task path" });
  await expect(path.getByRole("link")).toHaveText([
    "Onboarding",
    "Level 1",
    "Level 2",
    "Level 3",
    "Level 4",
  ]);
  await expect(live.getByRole("button", { name: "Add a subtask" })).toHaveCount(0);

  // A cycle is refused with its reason.
  await path.getByRole("link", { name: "Level 1" }).click();
  await expect(live.getByRole("heading", { level: 1, name: "Level 1" })).toBeVisible();
  await live.getByRole("button", { name: "Task actions" }).click();
  await live.getByRole("menuitem", { name: "Move to parent…" }).click();
  const dialog = live.getByRole("dialog");
  await dialog.getByLabel("Parent task number").fill(refs[2] as string);
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog.getByText("A task can't go under one of its own subtasks.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Progress, and finishing a parent with open subtasks asks first.
  await expect(live.getByText("0/4")).toBeVisible();
  await live.getByRole("button", { name: "Status: To Do" }).click();
  await live.getByRole("menuitemradio", { name: "Done" }).click();
  const confirm = live.getByRole("dialog");
  await expect(confirm).toContainText("Level 1 still has 4 open subtasks.");
  await confirm.getByRole("button", { name: "Move anyway" }).click();
  await expect(live.getByRole("button", { name: "Status: Done" })).toBeVisible();

  // The list shows the tree; expanding is remembered.
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/list`);
  await live.getByRole("button", { name: `Expand ${refs[0]}` }).click();
  await expect(live.getByRole("link", { name: `${refs[1]} Level 2` })).toBeVisible();
  await live.reload();
  await expect(live.getByRole("link", { name: `${refs[1]} Level 2` })).toBeVisible();

  // Subtasks appear on the board only when the project says so.
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  await expect(live.getByRole("link", { name: `${refs[1]} Level 2` })).toHaveCount(0);
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/settings`);
  await live.getByLabel(/Show subtasks on the board/).check();
  await expect(live.getByLabel(/Show subtasks on the board/)).toBeChecked();
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  await expect(live.getByRole("link", { name: `${refs[1]} Level 2` })).toBeVisible();
  await m.context.close();
});

test("the Subtasks section adds, ticks and unticks subtasks in the drawer (feature 005, 5b)", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Section");
  const live = m.page;
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(live, `${base}/projects`, { name: "Onboarding", key: "ONB" });
  const { task: top } = await api(live, `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  const { task: busy } = await api(live, `${base}/projects/ONB/tasks`, {
    title: "Install software",
    parent: top.ref,
  });
  await api(live, `${base}/projects/ONB/tasks`, { title: "Install VPN", parent: busy.ref });

  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board?task=${top.ref}`);
  const drawer = live.getByRole("dialog", { name: "Prepare laptop" });
  await drawer.getByRole("button", { name: "Add a subtask" }).click();
  const field = drawer.getByRole("textbox", { name: "Add a subtask" });
  await expect(field).toBeFocused();
  await field.fill("Order a bag");
  await field.press("Enter");
  await expect(drawer.getByRole("link", { name: "Order a bag" })).toBeVisible();
  await expect(field).toBeFocused();
  await field.fill("Set up mail");
  await drawer.getByRole("button", { name: "Add", exact: true }).click();
  await expect(drawer.getByRole("link", { name: "Set up mail" })).toBeVisible();
  await expect(drawer.getByText("0/4")).toBeVisible();
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(drawer).toBeVisible();

  // Tick one done and back.
  // The box follows from the cache a moment after the click, so check its state rather than
  // using check(), which expects the change synchronously.
  await drawer.getByRole("checkbox", { name: "Mark Order a bag done" }).click();
  await expect(drawer.getByRole("checkbox", { name: "Mark Order a bag not done" })).toBeChecked();
  await expect(drawer.getByText("1/4")).toBeVisible();
  await drawer.getByRole("checkbox", { name: "Mark Order a bag not done" }).click();
  await expect(drawer.getByRole("checkbox", { name: "Mark Order a bag done" })).not.toBeChecked();
  await expect(drawer.getByText("0/4")).toBeVisible();

  // A subtask with open subtasks of its own asks first.
  await drawer.getByRole("checkbox", { name: "Mark Install software done" }).click();
  const confirm = live.getByRole("dialog", { name: `Finish ${busy.ref}?` });
  await expect(confirm).toContainText("Install software still has 1 open subtask.");
  await confirm.getByRole("button", { name: "Move anyway" }).click();
  await expect(
    drawer.getByRole("checkbox", { name: "Mark Install software not done" }),
  ).toBeChecked();

  // A subtask's title opens its full page; Back returns to the drawer.
  await drawer.getByRole("link", { name: "Set up mail" }).click();
  await expect(live.getByRole("heading", { level: 1, name: "Set up mail" })).toBeVisible();
  await live.goBack();
  await expect(live.getByRole("dialog", { name: "Prepare laptop" })).toBeVisible();
  await m.context.close();
});
