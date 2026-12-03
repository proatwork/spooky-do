/**
 * Feature 004 User Stories 1 and 3 (quickstart scenarios 1–6, 10 and 11): comments on a task,
 * edited and deleted, read-only for Viewers and archived tasks, counted on cards, and mentions
 * chosen with the keyboard alone.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  acceptAsNewPerson,
  newMemberInNewWorkspace,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
  unique,
} from "./support";

async function api(page: Page, method: "post" | "patch" | "delete", path: string, data?: unknown) {
  const res = await page.request[method](path, { data, headers: sameOrigin(page) });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return res.status() === 204 ? {} : ((await res.json()) as Record<string, unknown>);
}

/** Posts from the composer with Ctrl or Cmd+Enter, and waits for the server to save it. */
async function postFromComposer(page: Page, text: string) {
  const box = page.getByRole("combobox", { name: "Add a comment" });
  await box.fill(text);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/comments") && r.request().method() === "POST"),
    box.press("ControlOrMeta+Enter"),
  ]);
}

const activity = (page: Page) => page.getByRole("list", { name: "Activity", exact: true });

test("comments are posted, edited, deleted and counted, and closed where they should be", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Comments");
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(m.page, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await api(m.page, "post", `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  const live = m.page;
  await settledGoto(live, `/workspace/${m.workspaceId}/t/ONB-1`);
  await expect(live.getByText("No comments yet. Ask a question or share an update.")).toBeVisible();

  // 1. A first comment, formatted, with a link that opens in a new tab; it survives a reload.
  await postFromComposer(
    live,
    "Ordered the **laptop**, see [the order](https://example.com/order)",
  );
  await expect(activity(live).locator("strong", { hasText: "laptop" })).toBeVisible();
  await live.reload();
  const order = activity(live).getByRole("link", { name: "the order" });
  await expect(order).toHaveAttribute("target", "_blank");
  await expect(order).toHaveAttribute("rel", "noopener noreferrer");

  // 2. Edit, then delete with the confirmation.
  await activity(live)
    .getByRole("button", { name: /Comment actions/ })
    .click();
  await live.getByRole("menuitem", { name: "Edit" }).click();
  await live.getByRole("combobox", { name: "Edit comment" }).fill("Ordered the laptop today");
  await live.getByRole("button", { name: "Save", exact: true }).click();
  await expect(activity(live).getByText("Ordered the laptop today")).toBeVisible();
  await expect(activity(live).getByText("edited", { exact: true })).toBeVisible();
  await activity(live)
    .getByRole("button", { name: /Comment actions/ })
    .click();
  await live.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = live.getByRole("dialog");
  await expect(
    dialog.getByText("Delete this comment? Nobody will be able to read it afterwards."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(activity(live).getByText("Comment deleted")).toBeVisible();
  await live.reload();
  await expect(activity(live).getByText("Comment deleted")).toBeVisible();
  await expect(live.getByText("Ordered the laptop today")).toHaveCount(0);
  // Gone from the API too: the timeline and the project's activity (quickstart 2).
  for (const path of [`${base}/tasks/ONB-1/timeline`, `${base}/projects/ONB/activity`]) {
    const body = await (await live.request.get(path)).text();
    expect(body, path).not.toContain("Ordered the laptop");
  }

  // 5. Empty and too-long comments are refused, keeping the text.
  const box = live.getByRole("combobox", { name: "Add a comment" });
  await live.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(live.getByText("Write something before sending.")).toBeVisible();
  await box.fill("x".repeat(10_001));
  await live.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(
    live.getByText("Comments can be up to 10,000 characters. This one has 10,001."),
  ).toBeVisible();
  await expect(box).toHaveValue("x".repeat(10_001));
  await box.fill("");

  // 3. The admin deletes the member's comment; the member gets no actions on the admin's.
  await postFromComposer(live, "Second thoughts");
  await postFromComposer(live, "Third thoughts");
  await api(page, "post", `${base}/tasks/ONB-1/comments`, { body: "From the admin" });
  await settledGoto(page, `/workspace/${m.workspaceId}/t/ONB-1`);
  const adminView = activity(page).getByRole("listitem").filter({ hasText: "Second thoughts" });
  await adminView.getByRole("button", { name: /Comment actions/ }).click();
  await expect(page.getByRole("menuitem", { name: "Edit" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(
    activity(page).getByRole("listitem").filter({ hasText: "Comment deleted" }),
  ).toHaveCount(2);
  await live.reload();
  await expect(
    activity(live)
      .getByRole("listitem")
      .filter({ hasText: "From the admin" })
      .getByRole("button", { name: /Comment actions/ }),
  ).toHaveCount(0);

  // 6. Counts: Third thoughts and the admin's comment are live.
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/board`);
  await expect(live.getByRole("img", { name: "2 comments" })).toBeVisible();
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/list`);
  await expect(live.getByRole("img", { name: "2 comments" })).toBeVisible();

  // 12. The project's activity: newest first, linking to the task, comment excerpts only.
  await settledGoto(live, `/workspace/${m.workspaceId}/p/ONB/activity`);
  const projectActivity = live.getByRole("list", { name: "Project activity" });
  await expect(projectActivity.getByRole("listitem").first()).toContainText("From the admin");
  await expect(projectActivity.getByText("Second thoughts")).toHaveCount(0);
  await projectActivity.getByRole("link", { name: "ONB-1 Prepare laptop" }).first().click();
  // The task opens in the drawer over the Activity view (feature 005).
  await expect(live).toHaveURL(`/workspace/${m.workspaceId}/p/ONB/activity?task=ONB-1`);
  await expect(live.getByRole("dialog", { name: "Prepare laptop" })).toBeVisible();

  // 4. Read-only: an archived task, then a Viewer.
  await api(live, "post", `${base}/tasks/ONB-1/archive`, {});
  await settledGoto(live, `/workspace/${m.workspaceId}/t/ONB-1`);
  await expect(live.getByText("This task is archived, so comments are closed.")).toBeVisible();
  await expect(live.getByRole("combobox", { name: "Add a comment" })).toHaveCount(0);
  await api(live, "post", `${base}/tasks/ONB-1/restore`, {});
  const me = (await (await live.request.get("/api/me")).json()) as { user: { id: string } };
  await api(page, "patch", `${base}/members/${me.user.id}`, { role: "viewer" });
  await live.reload();
  await expect(
    live.getByText("You're a Viewer here, so you can read comments but not write them."),
  ).toBeVisible();
  await expect(activity(live).getByText("Third thoughts")).toBeVisible();
  await expect(live.getByRole("button", { name: /Comment actions/ })).toHaveCount(0);
  await m.context.close();
});

test("a mention is chosen with the keyboard and follows the person", async ({
  page,
  browser,
}, testInfo) => {
  await signInAsAdmin(page);
  const m = await newMemberInNewWorkspace(browser, page, testInfo, "Mentions");
  const base = `/api/workspaces/${m.workspaceId}`;
  await api(m.page, "post", `${base}/projects`, { name: "Onboarding", key: "ONB" });
  await api(m.page, "post", `${base}/projects/ONB/tasks`, { title: "Prepare laptop" });
  // Anouk, a second member to mention.
  const invited = await api(page, "post", `${base}/invitations`, {
    email: `anouk+${unique(testInfo)}@example.com`,
    role: "member",
  });
  const anoukName = `Anouk ${unique(testInfo)}`;
  const anouk = await acceptAsNewPerson(browser, invited.link as string, anoukName);
  const anoukMe = (await (await anouk.page.request.get("/api/me")).json()) as {
    user: { id: string };
  };

  const live = m.page;
  await settledGoto(live, `/workspace/${m.workspaceId}/t/ONB-1`);
  const box = live.getByRole("combobox", { name: "Add a comment" });
  await box.click();
  await live.keyboard.type("Over to @Ano");
  await expect(box).toHaveAttribute("aria-expanded", "true");
  const option = live.getByRole("listbox", { name: "People" }).getByRole("option", {
    name: anoukName,
  });
  await expect(option).toBeVisible();
  await expect(box).toHaveAttribute(
    "aria-activedescendant",
    (await option.getAttribute("id")) ?? "",
  );
  await live.keyboard.press("Enter");
  await expect(box).toHaveValue(`Over to @[${anoukName}](mention:${anoukMe.user.id}) `);
  await live.keyboard.type("for the keys");
  await Promise.all([
    live.waitForResponse((r) => r.url().endsWith("/comments")),
    live.keyboard.press("ControlOrMeta+Enter"),
  ]);
  const mentionLink = activity(live).getByRole("link", { name: `@${anoukName}` });
  await expect(mentionLink).toHaveAttribute(
    "href",
    `/settings/workspace/${m.workspaceId}/members#member-${anoukMe.user.id}`,
  );

  // 11. Nobody matches: it says so, and the text stays plain.
  await box.click();
  await live.keyboard.type("Ask @zzz");
  await expect(live.getByText('No one in this workspace matches "zzz".')).toBeVisible();
  await Promise.all([
    live.waitForResponse((r) => r.url().endsWith("/comments")),
    live.keyboard.press("ControlOrMeta+Enter"),
  ]);
  await expect(activity(live).getByText("Ask @zzz")).toBeVisible();

  // The mention opens the member list at the person.
  await mentionLink.click();
  await expect(live).toHaveURL(new RegExp(`/members#member-${anoukMe.user.id}$`));
  await expect(live.locator(`[id="member-${anoukMe.user.id}"]`)).toBeInViewport();

  // It follows a rename, and says when the person has left.
  const renamed = `Anouk Renamed ${unique(testInfo)}`;
  await api(anouk.page, "patch", "/api/me", { name: renamed });
  await settledGoto(live, `/workspace/${m.workspaceId}/t/ONB-1`);
  await expect(activity(live).getByRole("link", { name: `@${renamed}` })).toBeVisible();
  await api(page, "delete", `${base}/members/${anoukMe.user.id}`);
  await live.reload();
  await expect(activity(live).getByRole("link", { name: `@${renamed}` })).toBeVisible();
  await expect(activity(live).getByText("(No longer in this workspace)")).toBeVisible();
  await anouk.context.close();
  await m.context.close();
});
