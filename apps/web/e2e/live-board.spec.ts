/** Feature 003 User Story 6 (quickstart scenario 16): two people on one board, live. */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

const LIVE_LIMIT_MS = 5_000;

async function api(page: Page, path: string, data: unknown) {
  const res = await page.request.post(path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as { task: { ref: string } };
}

test("changes on one board show on another within 5 seconds", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Live");
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(m.page, `${base}/projects`, { name: "Onboarding", key: "ONB" });
  const { task } = await api(m.page, `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });

  // Two people: the member and the workspace admin, both on the board.
  const watcher = page;
  const socket = watcher.waitForEvent("websocket", (ws) => ws.url().includes("/ws/project/"));
  await settledGoto(watcher, `/workspace/${m.workspaceId}/p/ONB/board`);
  await socket;
  await settledGoto(m.page, `/workspace/${m.workspaceId}/p/ONB/board`);

  // The member adds a task and moves one; the admin sees both.
  const input = m.page.getByLabel("New task in To Do");
  await input.fill("Write welcome email");
  await input.press("Enter");
  await expect(watcher.getByRole("link", { name: /ONB-2 Write welcome email/ })).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await api(m.page, `${base}/tasks/${task.ref}/move`, { columnId: "wfc_done" });
  await expect(
    watcher.getByRole("list", { name: "Done", exact: true }).getByRole("link"),
  ).toHaveText([/ONB-1 Prepare laptop/], { timeout: LIVE_LIMIT_MS });

  // The admin has ONB-1 open when the member archives it.
  await settledGoto(watcher, `/workspace/${m.workspaceId}/t/${task.ref}`);
  await expect(watcher.getByRole("heading", { level: 1, name: "Prepare laptop" })).toBeVisible();
  await watcher.waitForTimeout(500);
  await api(m.page, `${base}/tasks/${task.ref}/archive`, {});
  await expect(watcher.getByText(`${m.name} archived this task.`)).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await expect(watcher.getByRole("button", { name: "Edit Title" })).toHaveCount(0);
  await m.context.close();
});
