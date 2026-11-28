/** Feature 006 User Story 4 (quickstart scenario 8): read states follow across tabs within 5 s. */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

const LIVE_LIMIT_MS = 5_000;

async function post(page: Page, path: string, data: unknown) {
  const res = await page.request.post(path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
}

test("a mention shows on two tabs, and reading in one clears the other", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "LiveBell");
  const base = `/api/workspaces/${m.workspaceId}`;
  await post(m.page, `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await post(m.page, `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  const me = (await (await m.page.request.get("/api/me")).json()) as {
    user: { id: string; name: string };
  };

  const second = await m.page.context().newPage();
  for (const tab of [m.page, second]) {
    const socket = tab.waitForEvent("websocket", (ws) => ws.url().includes("/ws/user"));
    await settledGoto(tab, `/workspace/${m.workspaceId}`);
    await socket;
  }
  // The socket event fires on connect, before the server has accepted it (live-comments.spec.ts).
  await second.waitForTimeout(500);
  await post(page, `${base}/tasks/ONB-1/comments`, {
    body: `Ping @[${me.user.name}](mention:${me.user.id})`,
  });
  for (const [i, tab] of [m.page, second].entries()) {
    await expect(
      tab.getByRole("link", { name: "Notifications, 1 unread" }),
      `tab ${i + 1}`,
    ).toBeVisible({
      timeout: LIVE_LIMIT_MS,
    });
  }
  await settledGoto(m.page, "/inbox");
  await m.page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(second.getByRole("link", { name: "Notifications", exact: true })).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
});
