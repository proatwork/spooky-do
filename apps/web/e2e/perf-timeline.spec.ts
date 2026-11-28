/**
 * Feature 004 SC-002 (quickstart scenario 15): a task with 500 comments and 2,000 changes, in a
 * project with 200,000 changes, shows its latest entries within 1 second, as does the project's
 * Activity view, and earlier pages keep loading.
 */
import { expect, test } from "@playwright/test";
import {
  newMemberInNewWorkspace,
  sameOrigin,
  seedHistory,
  settledGoto,
  signInAsAdmin,
} from "./support";

const TASK_EVENTS = 2_500;
const PROJECT_EVENTS = 200_000;
const LATEST_MS = 1_000;

test("long histories: latest entries within 1 second", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "measured once, in Chromium");
  test.setTimeout(240_000);
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "PerfTimeline");
  const live = m.page;
  const headers = sameOrigin(live);
  const base = `/api/workspaces/${m.workspaceId}`;
  const created = await live.request.post(`${base}/projects`, {
    data: { name: "History", key: "HIS" },
    headers,
  });
  const { project } = (await created.json()) as { project: { id: string } };
  const ids: string[] = [];
  for (const title of ["Busy task", "Busy project"]) {
    const res = await live.request.post(`${base}/projects/HIS/tasks`, { data: { title }, headers });
    ids.push(((await res.json()) as { task: { id: string } }).task.id);
  }
  const me = (await (await live.request.get("/api/me")).json()) as { user: { id: string } };
  seedHistory({
    workspaceId: m.workspaceId,
    projectId: project.id,
    userId: me.user.id,
    taskId: ids[0] as string,
    events: TASK_EVENTS,
    projectTaskId: ids[1] as string,
    projectEvents: PROJECT_EVENTS,
  });

  await settledGoto(live, `/workspace/${m.workspaceId}`);
  let start = Date.now();
  await live.goto(`/workspace/${m.workspaceId}/t/HIS-1`);
  const list = live.getByRole("list", { name: "Activity", exact: true });
  await expect(list.getByText(`Seeded comment ${TASK_EVENTS}`)).toBeVisible();
  const timeline = Date.now() - start;

  start = Date.now();
  await live.goto(`/workspace/${m.workspaceId}/p/HIS/activity`);
  await expect(
    live.getByRole("list", { name: "Project activity" }).getByText(`Seeded comment ${TASK_EVENTS}`),
  ).toBeVisible();
  const activity = Date.now() - start;
  console.log(`latest entries: timeline ${timeline} ms, activity ${activity} ms`);
  expect(timeline).toBeLessThan(LATEST_MS);
  expect(activity).toBeLessThan(LATEST_MS);

  // Earlier pages keep coming, each within the same limit.
  await live.goto(`/workspace/${m.workspaceId}/t/HIS-1`);
  await expect(list.getByRole("listitem")).toHaveCount(50);
  for (let n = 2; n <= 4; n++) {
    const more = Date.now();
    await live.getByRole("button", { name: "Show earlier activity" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(n * 50);
    expect(Date.now() - more).toBeLessThan(LATEST_MS);
  }
  await m.context.close();
});
