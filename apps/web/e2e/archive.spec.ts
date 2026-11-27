/** Feature 003 User Story 5 (quickstart scenarios 13–14): archive and restore. */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

async function api(page: Page, path: string, data: unknown) {
  const res = await page.request.post(path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as { task: { ref: string } };
}

test("a subtree is archived and restored, and an admin archives the project", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Archive");
  const live = m.page;
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(live, `${base}/projects`, { name: "Onboarding", key: "ONB" });
  const { task: top } = await api(live, `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  const { task: child } = await api(live, `${base}/projects/ONB/tasks`, {
    title: "Order",
    parent: top.ref,
  });
  await api(live, `${base}/projects/ONB/tasks`, { title: "Install", parent: top.ref });

  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  await live
    .getByRole("button", { name: /Task actions$/ })
    .first()
    .click();
  await live.getByRole("menuitem", { name: "Archive" }).click();
  const dialog = live.getByRole("dialog");
  await expect(dialog).toContainText("Archive Prepare laptop and its 2 subtasks?");
  await dialog.getByRole("button", { name: "Archive" }).click();
  await expect(live.getByRole("link", { name: `${top.ref} Prepare laptop` })).toHaveCount(0);

  await live.getByRole("link", { name: "Archive", exact: true }).click();
  await expect(live.getByText(/Archived by/)).toBeVisible();
  const restoreChild = await live.request.post(`${base}/tasks/${child.ref}/restore`, {
    headers: sameOrigin(live),
  });
  expect(restoreChild.status()).toBe(409);
  await live.getByRole("button", { name: "Restore" }).click();
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  await expect(live.getByRole("link", { name: `${top.ref} Prepare laptop` })).toBeVisible();

  // The workspace admin archives the project; its tasks become read-only.
  await settledGoto(page, `/workspace/${m.workspaceId}/p/ONB/settings`);
  await page.getByRole("button", { name: "Archive project" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("Its 3 tasks become read-only");
  await confirm.getByRole("button", { name: "Archive project" }).click();
  await expect(
    page.getByText(
      "This project is archived, so it's read-only. A workspace admin can restore it.",
    ),
  ).toBeVisible();
  await settledGoto(live, `/workspace/${m.workspaceId}/t/${top.ref}`);
  await expect(
    live.getByText(
      "This project is archived, so it's read-only. A workspace admin can restore it.",
    ),
  ).toBeVisible();
  await expect(live.getByRole("button", { name: "Edit Title" })).toHaveCount(0);
  await m.context.close();
});
