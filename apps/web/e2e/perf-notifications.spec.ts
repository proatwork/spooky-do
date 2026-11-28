/**
 * Feature 006 SC-004 (spec "Performance and Query Budget"): with 5,000 notifications and 1,000
 * open tasks assigned to one person, the bell is right on load and the inbox and My tasks show
 * their first entries within 1 second.
 */
import { expect, test } from "@playwright/test";
import {
  newMemberInNewWorkspace,
  sameOrigin,
  seedNotifications,
  seedTasks,
  settledGoto,
  signInAsAdmin,
} from "./support";

const NOTIFICATIONS = 5_000;
/** The starter template spreads seeded tasks over three columns; one in three is done. */
const TASKS = 1_500;
const FIRST_ENTRIES_MS = 1_000;

test("5,000 notifications and 1,000 assigned tasks: first entries within 1 second", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "measured once, in Chromium");
  test.setTimeout(240_000);
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "PerfInbox");
  const live = m.page;
  const headers = sameOrigin(live);
  const base = `/api/workspaces/${m.workspaceId}`;
  const created = await live.request.post(`${base}/projects`, {
    data: { name: "Load", key: "LOD" },
    headers,
  });
  const { project } = (await created.json()) as { project: { id: string } };
  const me = (await (await live.request.get("/api/me")).json()) as { user: { id: string } };
  // The notified task lives in its own project: seeded ranks don't take new tasks.
  await live.request.post(`${base}/projects`, { data: { name: "Notified", key: "NTF" }, headers });
  const made = await live.request.post(`${base}/projects/NTF/tasks`, {
    data: { title: "Notified about" },
    headers,
  });
  const task = ((await made.json()) as { task: { id: string; ref: string } }).task;
  const timeline = (await (
    await live.request.get(`${base}/tasks/${task.ref}/timeline`)
  ).json()) as {
    items: { id: string }[];
  };
  seedTasks(m.workspaceId, project.id, me.user.id, TASKS);
  seedNotifications({
    workspaceId: m.workspaceId,
    projectId: project.id,
    userId: me.user.id,
    taskId: task.id,
    changeEventId: timeline.items[0]?.id as string,
    count: NOTIFICATIONS,
  });

  await settledGoto(live, `/workspace/${m.workspaceId}`);
  await expect(
    live.getByRole("link", { name: `Notifications, ${NOTIFICATIONS / 2} unread` }),
  ).toBeVisible();

  let start = Date.now();
  await live.goto("/inbox");
  await expect(live.getByRole("button", { name: "Mark as read" }).first()).toBeVisible();
  const inbox = Date.now() - start;

  start = Date.now();
  await live.goto(`/workspace/${m.workspaceId}/my-tasks`);
  await expect(live.getByRole("link", { name: /LOD-\d+/ }).first()).toBeVisible();
  const myTasks = Date.now() - start;
  await expect(live.getByRole("link", { name: /LOD-\d+/ })).toHaveCount(1_000);

  testInfo.annotations.push({
    type: "timings",
    description: `inbox ${inbox} ms, my tasks ${myTasks} ms`,
  });
  expect(inbox, "inbox first entries").toBeLessThan(FIRST_ENTRIES_MS);
  expect(myTasks, "My tasks first entries").toBeLessThan(FIRST_ENTRIES_MS);
});
