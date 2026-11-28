/**
 * Feature 004 User Story 5 (quickstart scenario 13): two people on one task. Comments, edits,
 * deletions and a rename reach the other within 5 seconds, and what they're typing stays put.
 */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

const LIVE_LIMIT_MS = 5_000;

async function api(page: Page, method: "post" | "patch" | "delete", path: string, data?: unknown) {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as Record<string, unknown>;
}

test("comments arrive live without disturbing someone typing", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "LiveComments");
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(m.page, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await api(m.page, "post", `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });

  // The admin watches and types; the member writes.
  const watcher = page;
  const socket = watcher.waitForEvent("websocket", (ws) => ws.url().includes("/ws/project/"));
  await settledGoto(watcher, `/workspace/${m.workspaceId}/t/ONB-1`);
  await socket;
  const box = watcher.getByRole("combobox", { name: "Add a comment" });
  await box.click();
  await watcher.keyboard.type("Half-written reply");
  const list = watcher.getByRole("list", { name: "Activity", exact: true });

  await settledGoto(m.page, `/workspace/${m.workspaceId}/t/ONB-1`);
  const composer = m.page.getByRole("combobox", { name: "Add a comment" });
  await composer.fill("Laptop ordered");
  await composer.press("ControlOrMeta+Enter");
  await expect(list.getByText("Laptop ordered")).toBeVisible({ timeout: LIVE_LIMIT_MS });
  await expect(box).toHaveValue("Half-written reply");
  await expect(box).toBeFocused();

  const comments = (await (
    await m.page.request.get(`${base}/tasks/ONB-1/timeline?filter=comments`)
  ).json()) as { items: { comment: { id: string } }[] };
  const id = comments.items[0]?.comment.id as string;
  await api(m.page, "patch", `${base}/comments/${id}`, { body: "Laptop ordered, arrives Friday" });
  await expect(list.getByText("Laptop ordered, arrives Friday")).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await api(m.page, "delete", `${base}/comments/${id}`);
  await expect(list.getByText("Comment deleted")).toBeVisible({ timeout: LIVE_LIMIT_MS });
  await api(m.page, "patch", `${base}/tasks/ONB-1`, { title: "Prepare the laptop" });
  await expect(
    list.getByText(/renamed this from "Prepare laptop" to "Prepare the laptop"/),
  ).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await expect(box).toHaveValue("Half-written reply");

  // The board and the project's activity follow too.
  const boardSocket = watcher.waitForEvent("websocket", (ws) => ws.url().includes("/ws/project/"));
  await settledGoto(watcher, `/workspace/${m.workspaceId}/p/ONB/board`);
  await boardSocket;
  await watcher.waitForTimeout(500);
  await api(m.page, "post", `${base}/tasks/ONB-1/comments`, { body: "One more" });
  await expect(watcher.getByRole("img", { name: "1 comment" })).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  const activitySocket = watcher.waitForEvent("websocket", (ws) =>
    ws.url().includes("/ws/project/"),
  );
  await settledGoto(watcher, `/workspace/${m.workspaceId}/p/ONB/activity`);
  await activitySocket;
  await watcher.waitForTimeout(500);
  await api(m.page, "post", `${base}/tasks/ONB-1/comments`, { body: "And another" });
  await expect(
    watcher.getByRole("list", { name: "Project activity" }).getByText("And another"),
  ).toBeVisible({ timeout: LIVE_LIMIT_MS });
  await m.context.close();
});
