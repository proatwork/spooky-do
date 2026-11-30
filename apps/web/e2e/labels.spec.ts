/**
 * Feature 009 User Stories 1 and 2 (quickstart scenarios 1 and 2): a member labels a task,
 * creating the label as they type, by keyboard alone; someone watching the board sees it live;
 * the timeline keeps the name it had; an admin renames and deletes it in Workspace → Labels.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  expectContentAccessible,
  newMemberInNewWorkspace,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
} from "./support";

const LIVE_LIMIT_MS = 5_000;

async function api(page: Page, method: "post" | "patch", path: string, data?: unknown) {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as Record<string, unknown>;
}

test("a member labels a task by keyboard, and the board shows it live", async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Labels");
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(m.page, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await api(m.page, "post", `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });

  // The admin watches the board.
  const socket = page.waitForEvent("websocket", (ws) => ws.url().includes("/ws/project/"));
  await settledGoto(page, `/workspace/${m.workspaceId}/p/ONB/board`);
  await socket;

  await settledGoto(m.page, `/workspace/${m.workspaceId}/t/ONB-1`);
  const properties = m.page.getByRole("region", { name: "Properties" });
  const add = properties.getByRole("button", { name: "Add label" });
  await add.focus();
  await m.page.keyboard.press("Enter");
  const input = m.page.getByRole("combobox", { name: "Find or create a label" });
  await expect(input).toBeFocused();
  await m.page.keyboard.type("Vendor");
  await expect(m.page.getByRole("option", { name: "Create label Vendor" })).toBeVisible();
  await m.page.keyboard.press("ArrowDown");
  await m.page.keyboard.press("Enter");
  await m.page.keyboard.press("Escape");
  await expect(properties.getByText("Vendor", { exact: true })).toBeVisible();

  const card = page.getByRole("listitem").filter({ hasText: "Prepare laptop" });
  await expect(card.getByRole("list", { name: "Labels" }).getByText("Vendor")).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await expectContentAccessible(m.page, "task with a label", browserName);

  // Renamed later, the timeline still says what it was called.
  const { labels } = (await (await m.page.request.get(`${base}/labels`)).json()) as {
    labels: { id: string; name: string }[];
  };
  const vendor = labels.find((l) => l.name === "Vendor") as { id: string };
  await api(page, "patch", `${base}/labels/${vendor.id}`, { name: "Supplier", color: "teal" });
  await settledGoto(m.page, `/workspace/${m.workspaceId}/t/ONB-1`);
  await expect(properties.getByText("Supplier", { exact: true })).toBeVisible();
  await expect(m.page.getByText(/added the label Vendor/)).toBeVisible();

  await properties.getByRole("button", { name: "Remove label Supplier" }).click();
  await expect(m.page.getByText(/removed the label Supplier/)).toBeVisible();
  await m.page.close();
});
