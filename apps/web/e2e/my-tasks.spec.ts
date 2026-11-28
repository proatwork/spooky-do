/** Feature 006 User Story 5 (quickstart scenario 11): My tasks lists, orders, opens and updates. */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

const LIVE_LIMIT_MS = 5_000;

async function api(page: Page, method: "post" | "patch", path: string, data: unknown) {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as Record<string, unknown>;
}

test("open assigned tasks, soonest due first, update live", async ({ page, browser }, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "MyTasks");
  const base = `/api/workspaces/${m.workspaceId}`;
  const me = (await (await m.page.request.get("/api/me")).json()) as { user: { id: string } };
  const mine = [me.user.id];
  const made = await api(m.page, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  const columns = made.columns as { id: string; category: string }[];
  await api(page, "post", `${base}/projects/ONB/tasks`, { title: "No date", assigneeIds: mine });
  await api(page, "post", `${base}/projects/ONB/tasks`, {
    title: "Overdue",
    dueDate: "2020-01-01",
    assigneeIds: mine,
  });
  await api(page, "post", `${base}/projects/ONB/tasks`, {
    title: "Later",
    dueDate: "2031-01-01",
    assigneeIds: mine,
  });
  await api(page, "post", `${base}/projects/ONB/tasks`, { title: "Someone else's" });

  const socket = m.page.waitForEvent("websocket", (ws) => ws.url().includes("/ws/user"));
  await settledGoto(m.page, `/workspace/${m.workspaceId}`);
  await socket;
  await m.page.getByRole("link", { name: "My tasks" }).click();
  await expect(m.page.getByRole("heading", { level: 1, name: "My tasks" })).toBeVisible();
  const rows = m.page.getByRole("list").filter({ hasText: "ONB-" }).getByRole("link");
  await expect(rows).toHaveText([/Overdue/, /Later/, /No date/]);
  await expect(rows.first()).toContainText(/Overdue, due/);

  const done = columns.find((c) => c.category === "done")?.id;
  await api(page, "post", `${base}/tasks/ONB-2/move`, { columnId: done });
  await expect(rows).toHaveText([/Later/, /No date/], { timeout: LIVE_LIMIT_MS });

  await rows.first().click();
  await expect(m.page).toHaveURL(/\/p\/ONB\/board\?task=ONB-3/);
  await expect(m.page.getByRole("dialog")).toBeVisible();
});
