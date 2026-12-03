/**
 * Feature 006 User Stories 1, 3 and 6 (quickstart scenarios 1, 7, 10, 12): a mention reaches the
 * bell live, the inbox opens the highlighted comment, read states work, a deleted comment shows
 * no text, and settings silence a type.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

const LIVE_LIMIT_MS = 5_000;

async function api(
  page: Page,
  method: "post" | "patch" | "put" | "delete",
  path: string,
  data?: unknown,
) {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return res.status() === 204 ? {} : ((await res.json()) as Record<string, unknown>);
}

async function setup(
  page: Page,
  browser: Parameters<typeof newMemberInNewWorkspace>[0],
  testInfo: Parameters<typeof newMemberInNewWorkspace>[2],
) {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Notify");
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(m.page, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await api(m.page, "post", `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  const me = (await (await m.page.request.get("/api/me")).json()) as {
    user: { id: string; name: string };
  };
  return { m, base, memberId: me.user.id, memberName: me.user.name };
}

test("a mention reaches the bell live and opens the highlighted comment", async ({
  page,
  browser,
}, testInfo) => {
  const { m, base, memberId, memberName } = await setup(page, browser, testInfo);
  const socket = m.page.waitForEvent("websocket", (ws) => ws.url().includes("/ws/user"));
  await settledGoto(m.page, `/workspace/${m.workspaceId}`);
  await socket;
  await expect(m.page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();

  await api(page, "post", `${base}/tasks/ONB-1/comments`, {
    body: `Can you check this, @[${memberName}](mention:${memberId})?`,
  });
  const bell = m.page.getByRole("link", { name: "Notifications, 1 unread" });
  await expect(bell).toBeVisible({ timeout: LIVE_LIMIT_MS });

  await bell.click();
  await expect(m.page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
  if (testInfo.project.name !== "firefox") {
    // SC-008 on a populated inbox (axe crashes Firefox's page process, see a11y.spec.ts). Only
    // the inbox itself: the shell around it is a11y.spec.ts's job.
    await m.page.waitForFunction(() => document.getAnimations().length === 0);
    const { violations } = await new AxeBuilder({ page: m.page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .include("main")
      .exclude("[data-base-ui-focus-guard]")
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(", ")}`)).toEqual([]);
  }
  const entry = m.page.getByRole("link", { name: /mentioned you in a comment/ });
  await expect(m.page.getByText("Can you check this,", { exact: false })).toBeVisible();
  await entry.click();
  await expect(m.page).toHaveURL(/\/t\/ONB-1/);
  const highlighted = m.page.locator("li[id^='timeline-entry-'].outline-accent");
  await expect(highlighted).toContainText("Can you check this");
  await expect(m.page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
});

test("read states, the unread filter and a deleted comment", async ({
  page,
  browser,
}, testInfo) => {
  const { m, base, memberId, memberName } = await setup(page, browser, testInfo);
  const posted = await api(page, "post", `${base}/tasks/ONB-1/comments`, {
    body: `Secret plan @[${memberName}](mention:${memberId})`,
  });
  await api(page, "post", `${base}/projects/ONB/tasks`, {
    title: "Second",
    assigneeIds: [memberId],
  });
  await settledGoto(m.page, "/inbox");
  await expect(m.page.getByRole("link", { name: /assigned you/ })).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await m.page.getByRole("button", { name: "Mark as read" }).first().click();
  await m.page.getByRole("switch", { name: "Unread only" }).click();
  await expect(m.page.getByRole("button", { name: "Mark as read" })).toHaveCount(1);
  await m.page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(m.page.getByText("No unread notifications.")).toBeVisible();
  await m.page.getByRole("switch", { name: "Unread only" }).click();

  const commentId = (posted.comment as { id: string }).id;
  await api(page, "delete", `${base}/comments/${commentId}`);
  await settledGoto(m.page, "/inbox");
  await expect(m.page.getByText("Comment deleted")).toBeVisible();
  await expect(m.page.getByText("Secret plan")).toHaveCount(0);
});

test("settings silence a type; mentions still arrive", async ({ page, browser }, testInfo) => {
  const { m, base, memberId, memberName } = await setup(page, browser, testInfo);
  await settledGoto(m.page, "/settings/account");
  await m.page.getByRole("switch", { name: "Status changes", exact: true }).click();
  await expect(
    m.page.getByRole("switch", { name: "Status changes", exact: true }),
  ).not.toBeChecked();
  const project = (await (await m.page.request.get(`${base}/projects/ONB`)).json()) as {
    columns: { id: string; category: string }[];
  };
  const doing = project.columns.find((c) => c.category === "in_progress")?.id;
  await api(page, "post", `${base}/tasks/ONB-1/move`, { columnId: doing });
  await api(page, "post", `${base}/tasks/ONB-1/comments`, {
    body: `Moved it @[${memberName}](mention:${memberId})`,
  });
  await settledGoto(m.page, "/inbox");
  await expect(m.page.getByRole("link", { name: /mentioned you in a comment/ })).toBeVisible({
    timeout: LIVE_LIMIT_MS,
  });
  await expect(m.page.getByRole("link", { name: /moved this/ })).toHaveCount(0);
});
