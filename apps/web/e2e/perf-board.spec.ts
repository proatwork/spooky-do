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
  // The column's count comes with its first page (feature 005 R7): every seeded To Do task.
  await expect(live.getByRole("heading", { level: 2, name: /^To Do/ })).toContainText(
    /3,?33[34] tasks/,
  );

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

/** Milliseconds from the click on `trigger` until `ready` matches something in the page. */
async function timeFromClick(
  page: import("@playwright/test").Page,
  trigger: import("@playwright/test").Locator,
  ready: string,
): Promise<number> {
  await page.evaluate((selectorText) => {
    const w = window as unknown as { __clicked?: number; __ready?: Promise<number> };
    w.__clicked = undefined;
    document.addEventListener("click", () => (w.__clicked = performance.now()), {
      capture: true,
      once: true,
    });
    w.__ready = new Promise<number>((resolve) => {
      const [selector, text] = selectorText.split("|") as [string, string];
      const check = () =>
        [...document.querySelectorAll(selector)].some((el) => el.textContent?.includes(text));
      const observer = new MutationObserver(() => {
        if (w.__clicked !== undefined && check()) {
          observer.disconnect();
          resolve(performance.now() - (w.__clicked as number));
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  }, ready);
  await trigger.click();
  return page.evaluate(() => (window as unknown as { __ready: Promise<number> }).__ready);
}

test("feature 005: the drawer, the dialog and the two timed flows", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "measured once, in Chromium");
  test.setTimeout(120_000);
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Perf005");
  const live = m.page;
  const base = `/api/workspaces/${m.workspaceId}`;
  await live.request.post(`${base}/projects`, {
    data: { name: "Quick", key: "QCK" },
    headers: sameOrigin(live),
  });
  await live.request.post(`${base}/projects/QCK/tasks`, {
    data: { title: "Prepare laptop" },
    headers: sameOrigin(live),
  });
  const board = `/workspace/${m.workspaceId}/p/QCK/board`;

  // SC-004: the drawer's title within 0.3 s from a card on screen, 1 s from a link.
  await settledGoto(live, board);
  const fromCard = await timeFromClick(
    live,
    live.getByRole("link", { name: "QCK-1 Prepare laptop" }),
    "[role=dialog] h2|Prepare laptop",
  );
  await live.keyboard.press("Escape");
  let start = Date.now();
  await live.goto(`${board}?task=QCK-1`);
  await expect(
    live
      .getByRole("dialog", { name: "Prepare laptop" })
      .getByRole("heading", { level: 2, name: "Prepare laptop" }),
  ).toBeVisible();
  const fromLink = Date.now() - start;
  await live.keyboard.press("Escape");

  // A created card shows within 0.1 s and is saved within 1 s.
  await live.getByRole("button", { name: "Add a task to To Do" }).click();
  const dialog = live.getByRole("dialog", { name: "QCK › New task" });
  await dialog.getByRole("textbox", { name: "Task title" }).fill("Perf card");
  const saved = live.waitForResponse(
    (r) => r.url().endsWith("/projects/QCK/tasks") && r.request().method() === "POST",
  );
  start = Date.now();
  const shown = await timeFromClick(
    live,
    dialog.getByRole("button", { name: "Create task" }),
    "ul li|Perf card",
  );
  await saved;
  const save = Date.now() - start;
  console.log(
    `drawer: from card ${fromCard.toFixed(0)} ms, from link ${fromLink} ms; card shown ${shown.toFixed(0)} ms, saved ${save} ms`,
  );
  expect(fromCard).toBeLessThan(300);
  expect(fromLink).toBeLessThan(1_000);
  expect(shown).toBeLessThan(100);
  expect(save).toBeLessThan(1_000);

  // SC-001: open a task, change its four properties and close it, in under 15 seconds.
  start = Date.now();
  await live.getByRole("link", { name: "QCK-1 Prepare laptop" }).click();
  const drawer = live.getByRole("dialog", { name: "Prepare laptop" });
  await drawer.getByRole("button", { name: "Status: To Do" }).click();
  await live.getByRole("menuitemradio", { name: "In Progress" }).click();
  await drawer.getByRole("button", { name: "Priority: No priority" }).click();
  await live.getByRole("menuitemradio", { name: "High" }).click();
  await drawer.getByRole("button", { name: "Assignees: Unassigned" }).click();
  await live.getByRole("option", { name: m.name }).click();
  await live.keyboard.press("Escape");
  await drawer.getByRole("button", { name: "Due date: No due date" }).click();
  await live.getByLabel("Due date", { exact: true }).fill("2099-12-04");
  await live.keyboard.press("Escape");
  await expect(drawer.getByRole("button", { name: "Priority: High" })).toBeVisible();
  await drawer.getByRole("button", { name: "Close task" }).click();
  await expect(drawer).toHaveCount(0);
  const sc001 = Date.now() - start;

  // SC-002: three tasks, each with a priority and an assignee, in under 60 seconds.
  start = Date.now();
  await live.getByRole("button", { name: "Add a task to To Do" }).click();
  await dialog.getByRole("checkbox", { name: "Create more" }).check();
  await dialog.getByRole("button", { name: "Priority: No priority" }).click();
  await live.getByRole("menuitemradio", { name: "Medium" }).click();
  await dialog.getByRole("button", { name: "Assignees: Unassigned" }).click();
  await live.getByRole("option", { name: m.name }).click();
  await live.keyboard.press("Escape");
  for (const [i, title] of ["One", "Two", "Three"].entries()) {
    await dialog.getByRole("textbox", { name: "Task title" }).fill(title);
    await dialog.getByRole("button", { name: "Create task" }).click();
    await expect(dialog.getByText(`QCK-${i + 3} created.`)).toBeVisible();
  }
  const sc002 = Date.now() - start;
  console.log(`SC-001 ${sc001} ms, SC-002 ${sc002} ms`);
  expect(sc001).toBeLessThan(15_000);
  expect(sc002).toBeLessThan(60_000);
  await m.context.close();
});
