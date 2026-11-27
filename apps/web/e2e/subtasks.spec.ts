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
  const refs: string[] = [];
  for (let level = 1; level <= 5; level++) {
    const { task } = await api(live, `${base}/projects/ONB/tasks`, {
      title: `Level ${level}`,
      ...(refs.length ? { parent: refs.at(-1) } : {}),
    });
    refs.push(task.ref);
  }

  // The deepest task: breadcrumb back to the top, and no sixth level.
  await settledGoto(live, `/workspace/${m.workspaceId}/t/${refs[4]}`);
  const path = live.getByRole("navigation", { name: "Task path" });
  await expect(path.getByRole("link")).toHaveText([
    "Onboarding",
    "Level 1",
    "Level 2",
    "Level 3",
    "Level 4",
  ]);
  await expect(live.getByLabel(`New subtask of ${refs[4]}`)).toHaveCount(0);

  // A cycle is refused with its reason.
  await path.getByRole("link", { name: "Level 1" }).click();
  await expect(live.getByRole("heading", { level: 1, name: "Level 1" })).toBeVisible();
  await live.getByRole("button", { name: "Move to parent…" }).click();
  const dialog = live.getByRole("dialog");
  await dialog.getByLabel("Parent task number").fill(refs[2] as string);
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog.getByText("A task can't go under one of its own subtasks.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Progress, and finishing a parent with open subtasks asks first.
  await expect(live.getByText("0 of 4 done").first()).toBeVisible();
  await live.getByLabel("Status").selectOption({ label: "Done" });
  const confirm = live.getByRole("dialog");
  await expect(confirm).toContainText("Level 1 still has 4 open subtasks.");
  await confirm.getByRole("button", { name: "Move anyway" }).click();
  await expect(live.getByLabel("Status")).toHaveValue("wfc_done");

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
