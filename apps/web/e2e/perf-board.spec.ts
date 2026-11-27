/**
 * Feature 003 SC-002 (quickstart scenario 17): a project with 10,000 tasks shows its first tasks
 * within 1 second, on the board and in the list, and paging further keeps working.
 */
import { expect, test } from "@playwright/test";
import {
  newMemberInNewWorkspace,
  sameOrigin,
  seedTasks,
  settledGoto,
  signInAsAdmin,
} from "./support";

const TASKS = 10_000;
const FIRST_TASKS_MS = 1_000;

test("10,000 tasks: first tasks within 1 second", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "measured once, in Chromium");
  test.setTimeout(120_000);
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Perf");
  const live = m.page;
  const created = await live.request.post(`/api/workspaces/${m.workspaceId}/projects`, {
    data: { name: "Big", key: "BIG" },
    headers: sameOrigin(live),
  });
  const { project } = (await created.json()) as { project: { id: string } };
  const me = (await (await live.request.get("/api/me")).json()) as { user: { id: string } };
  seedTasks(m.workspaceId, project.id, me.user.id, TASKS);

  await settledGoto(live, `/workspace/${m.workspaceId}`);
  let start = Date.now();
  await live.goto(`/workspace/${m.workspaceId}/p/BIG/board`);
  await expect(live.getByRole("link", { name: /^BIG-\d+ Seeded task/ }).first()).toBeVisible();
  const board = Date.now() - start;

  start = Date.now();
  await live.goto(`/workspace/${m.workspaceId}/p/BIG/list`);
  await expect(live.getByRole("link", { name: /^BIG-1 Seeded task 1$/ })).toBeVisible();
  const list = Date.now() - start;
  console.log(`first tasks: board ${board} ms, list ${list} ms`);
  expect(board).toBeLessThan(FIRST_TASKS_MS);
  expect(list).toBeLessThan(FIRST_TASKS_MS);

  // Paging on keeps working: three more pages of a column.
  await live.goto(`/workspace/${m.workspaceId}/p/BIG/board`);
  const todo = live.getByRole("list", { name: "To Do", exact: true });
  await expect(todo.getByRole("listitem")).toHaveCount(50);
  for (let page = 2; page <= 4; page++) {
    const more = Date.now();
    await live.getByRole("button", { name: "Show more" }).first().click();
    await expect(todo.getByRole("listitem")).toHaveCount(page * 50);
    expect(Date.now() - more).toBeLessThan(FIRST_TASKS_MS);
  }
  await m.context.close();
});
