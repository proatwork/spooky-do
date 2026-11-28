/**
 * Feature 004 User Story 2 (quickstart scenarios 7 and 9): every change to a task reads as a
 * sentence in its timeline, in order, and "Comments only" is remembered after a reload.
 */
import { expect, type Page, test } from "@playwright/test";
import { newMemberInNewWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

async function api(page: Page, method: "post" | "patch" | "put", path: string, data: unknown) {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as Record<string, unknown>;
}

test("a task's timeline tells its story in plain sentences", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Timeline");
  const base = `/api/workspaces/${m.workspaceId}`;
  const live = m.page;
  await api(live, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await api(live, "post", `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  await api(live, "post", `${base}/projects/ONB/tasks`, { title: "Set up accounts" });
  const me = (await (await live.request.get("/api/me")).json()) as { user: { id: string } };

  await api(live, "patch", `${base}/tasks/ONB-1`, { title: "Prepare the laptop" });
  await api(live, "post", `${base}/tasks/ONB-1/move`, { columnId: "wfc_in_progress" });
  await api(live, "patch", `${base}/tasks/ONB-1`, { priority: "high" });
  await api(live, "patch", `${base}/tasks/ONB-1`, { dueDate: "2026-12-04" });
  await api(live, "patch", `${base}/tasks/ONB-1`, { dueDate: null });
  await api(live, "put", `${base}/tasks/ONB-1/assignees`, { userIds: [me.user.id] });
  await api(live, "put", `${base}/tasks/ONB-1/assignees`, { userIds: [] });
  await api(live, "post", `${base}/tasks/ONB-1/reparent`, { parent: "ONB-2" });
  await api(live, "post", `${base}/tasks/ONB-1/reparent`, { parent: null });
  await api(live, "post", `${base}/tasks/ONB-1/comments`, { body: "Halfway there" });
  await api(live, "post", `${base}/tasks/ONB-1/reparent`, { parent: "ONB-2" });
  await api(live, "post", `${base}/tasks/ONB-2/archive`, {});
  await api(live, "post", `${base}/tasks/ONB-2/restore`, {});

  await settledGoto(live, `/workspace/${m.workspaceId}/t/ONB-1`);
  const entries = live.getByRole("list", { name: "Activity", exact: true }).getByRole("listitem");
  const who = m.name;
  await expect(entries).toHaveText([
    new RegExp(`${who} created this task`),
    new RegExp(`${who} renamed this from "Prepare laptop" to "Prepare the laptop"`),
    new RegExp(`${who} moved this from To Do to In Progress`),
    new RegExp(`${who} set the priority to High`),
    new RegExp(`${who} set the due date to Dec 4`),
    new RegExp(`${who} cleared the due date`),
    new RegExp(`${who} assigned ${who}`),
    new RegExp(`${who} unassigned ${who}`),
    new RegExp(`${who} moved this under ONB-2 Set up accounts`),
    new RegExp(`${who} moved this to the top level`),
    /Halfway there/,
    new RegExp(`${who} moved this under ONB-2 Set up accounts`),
    new RegExp(`${who} archived ONB-2 Set up accounts with its subtasks`),
    new RegExp(`${who} restored this task`),
  ]);
  // Every entry carries its full date and time.
  await expect(entries.first().locator("time")).toHaveAttribute("datetime", /^\d{4}-\d\d-\d\dT/);

  // 9. Comments only, remembered after a reload.
  await live.getByRole("radio", { name: "Comments only" }).click();
  await expect(entries).toHaveText([/Halfway there/]);
  await live.reload();
  await expect(live.getByRole("radio", { name: "Comments only" })).toBeChecked();
  await expect(entries).toHaveText([/Halfway there/]);
  await live.getByRole("radio", { name: "All activity" }).click();
  await expect(entries).toHaveCount(14);
  await m.context.close();
});
