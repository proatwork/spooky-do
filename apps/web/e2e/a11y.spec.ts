/**
 * Feature 002 SC-002: every screen has zero automated WCAG 2.2 AA violations, in Light and in
 * Dark (axe-core, research R10). Accounts stay on Auto, so the emulated colour scheme picks the
 * theme on signed-in and signed-out pages alike.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { FIRST_WORKSPACE, openWorkspace, sameOrigin, settledGoto, signInAsAdmin } from "./support";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SCHEMES = ["light", "dark"] as const;
const SIGNED_IN_SCREENS_TIMEOUT_MS = 90_000;

/**
 * Base UI's focus guards: invisible spans that keep focus inside an open popup. In WebKit they
 * carry `role="button"` without a name (Base UI's VoiceOver workaround); they're third-party
 * internals, never reached by Tab from outside the popup.
 */
const THIRD_PARTY = "[data-base-ui-focus-guard]";

async function expectNoViolations(page: Page, screen: string) {
  await page.waitForLoadState("networkidle");
  // Popups fade in; mid-fade text has the wrong contrast, so wait until nothing is animating.
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_22_AA)
    .exclude(THIRD_PARTY)
    .analyze();
  const summary = violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
  expect(summary, `${screen}: axe violations`).toEqual([]);
}

/*
 * Chromium and WebKit only: under axe, Firefox's content process crashes ("Page crashed")
 * whenever axe computes a name through `aria-labelledby`, as Base UI fields, menus and the
 * switcher do. That's 001's markup as much as 002's. The DOM axe checks is the same in every
 * browser, so two engines cover SC-002.
 */
test.skip(({ browserName }) => browserName === "firefox", "axe crashes Firefox's page process");

for (const scheme of SCHEMES) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    test("signed-out screens", async ({ page }) => {
      // The deployment is claimed by now, so the setup screen is shown with its status faked.
      await page.route("**/api/setup/status", (route) =>
        route.fulfill({ json: { state: "unclaimed" } }),
      );
      await settledGoto(page, "/setup");
      await expect(page.getByLabel("Setup code")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      await expectNoViolations(page, "setup");
      await page.unroute("**/api/setup/status");

      for (const [path, screen] of [
        ["/sign-in", "sign-in"],
        ["/reset-password", "reset password"],
        ["/reset-password/not-a-real-token", "new password"],
        // Feature 007: a bad unsubscribe link; email.spec.ts checks the real one.
        ["/unsubscribe/not-a-real-token", "unsubscribe"],
      ] as const) {
        await settledGoto(page, path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoViolations(page, screen);
      }
    });

    test("invitation", async ({ page, browser }) => {
      await signInAsAdmin(page);
      const id = await openWorkspace(page, FIRST_WORKSPACE);
      const invited = await page.request.post(`/api/workspaces/${id}/invitations`, {
        data: { email: `a11y-${scheme}-${Date.now()}@example.com`, role: "member" },
        headers: sameOrigin(page),
      });
      const { link } = (await invited.json()) as { link: string };
      const visitor = await browser.newContext({ colorScheme: scheme });
      const visitorPage = await visitor.newPage();
      await visitorPage.goto(link);
      await expect(visitorPage.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoViolations(visitorPage, "invitation");
      await visitor.close();
    });

    test("signed-in screens", async ({ page }) => {
      // About 20 screens, each waiting for its animations; near the 30 s default in WebKit, and
      // a timeout mid-request leaves the dev server wedged for every later spec.
      test.setTimeout(SIGNED_IN_SCREENS_TIMEOUT_MS);
      await signInAsAdmin(page);
      const id = await openWorkspace(page, FIRST_WORKSPACE);
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      // A project with a task, a subtask and an archived task (created once per run).
      const made = await page.request.post(`/api/workspaces/${id}/projects`, {
        data: { name: "Accessibility", key: "A11Y" },
        headers: sameOrigin(page),
      });
      if (made.status() === 201) {
        const base = `/api/workspaces/${id}/projects/A11Y/tasks`;
        const headers = sameOrigin(page);
        await page.request.post(base, { data: { title: "Prepare laptop" }, headers });
        await page.request.post(base, {
          data: { title: "Order hardware", parent: "A11Y-1" },
          headers,
        });
        await page.request.post(base, { data: { title: "Old task" }, headers });
        await page.request.post(`/api/workspaces/${id}/tasks/A11Y-3/archive`, { headers });
        await page.request.patch(`/api/workspaces/${id}/tasks/A11Y-1`, {
          data: {
            priority: "high",
            dueDate: "2020-01-01",
            description: "**Bold** and a [link](https://example.com)",
          },
          headers,
        });
        // Feature 004: a timeline with comments, one with a mention, and one deleted.
        const me = (await (await page.request.get("/api/me")).json()) as { user: { id: string } };
        const comments = `/api/workspaces/${id}/tasks/A11Y-1/comments`;
        await page.request.post(comments, {
          data: { body: `Thanks @[Ana Pop](mention:${me.user.id}), see **this**` },
          headers,
        });
        const gone = await page.request.post(comments, { data: { body: "Gone" }, headers });
        const goneId = ((await gone.json()) as { comment: { id: string } }).comment.id;
        await page.request.delete(`/api/workspaces/${id}/comments/${goneId}`, { headers });
        await page.request.patch(`/api/workspaces/${id}/tasks/A11Y-1`, {
          data: { title: "Prepare the laptop" },
          headers,
        });
        // Feature 006: something on My tasks.
        await page.request.put(`/api/workspaces/${id}/tasks/A11Y-1/assignees`, {
          data: { userIds: [me.user.id] },
          headers,
        });
      }
      for (const [path, screen] of [
        ["/onboarding", "onboarding"],
        [`/workspace/${id}`, "workspace home"],
        [`/settings/workspace/${id}/members`, "members"],
        [`/settings/workspace/${id}/general`, "workspace settings"],
        [`/settings/workspace/${id}/audit`, "workspace audit"],
        ["/settings/account", "profile"],
        ["/settings/deployment/workspaces", "admin workspaces"],
        ["/settings/deployment/users", "admin users"],
        ["/settings/deployment/sign-in", "admin sign-in methods"],
        // Feature 007; email.spec.ts checks it again with a setup and a delivery log.
        ["/settings/deployment/email", "admin email"],
        ["/settings/deployment/domains", "admin company domains"],
        ["/settings/deployment/audit", "admin audit log"],
        // Feature 003.
        [`/workspace/${id}/p/A11Y/board`, "project board"],
        [`/workspace/${id}/p/A11Y/list`, "project list"],
        [`/workspace/${id}/p/A11Y/archive`, "project archive"],
        [`/workspace/${id}/p/A11Y/settings`, "project settings"],
        [`/workspace/${id}/t/A11Y-1`, "task detail"],
        // Feature 004.
        [`/workspace/${id}/p/A11Y/activity`, "project activity"],
        [`/workspace/${id}/projects/archived`, "archived projects"],
        // Feature 006 (a populated inbox is checked in notifications.spec.ts).
        ["/inbox", "inbox"],
        [`/workspace/${id}/my-tasks`, "my tasks"],
      ] as const) {
        await settledGoto(page, path);
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        await expectNoViolations(page, screen);
      }
      // Feature 004: the mention suggestions, open, and the comment actions menu.
      await settledGoto(page, `/workspace/${id}/t/A11Y-1`);
      await page.getByRole("combobox", { name: "Add a comment" }).click();
      await page.keyboard.type("@An");
      await expect(page.getByRole("listbox", { name: "People" })).toBeVisible();
      await expectNoViolations(page, "mention suggestions");
      await page.keyboard.press("Escape");
      await page.getByRole("combobox", { name: "Add a comment" }).fill("");
      await page
        .getByRole("button", { name: /Comment actions/ })
        .first()
        .click();
      await expect(page.getByRole("menu")).toBeVisible();
      await expectNoViolations(page, "comment actions");
      await page.keyboard.press("Escape");
      // The account menu and the workspace switcher, open.
      await settledGoto(page, `/workspace/${id}`);
      await page.getByRole("button", { name: "Account menu" }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await expectNoViolations(page, "account menu");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Switch workspace" }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await expectNoViolations(page, "workspace switcher");
      await page.keyboard.press("Escape");

      // Feature 005: the task drawer with a chip's menu open, the full page wide and at phone
      // width, and the new-task dialog. The sidebar's two groups are on every screen above.
      await settledGoto(page, `/workspace/${id}/p/A11Y/board?task=A11Y-1`);
      const drawer = page.getByRole("dialog", { name: "Prepare the laptop" });
      await expect(
        drawer.getByRole("heading", { level: 2, name: "Prepare the laptop" }),
      ).toBeVisible();
      await expectNoViolations(page, "task drawer");
      await drawer.getByRole("button", { name: /^Status:/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await expectNoViolations(page, "task drawer, status menu open");
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 375, height: 800 });
      await settledGoto(page, `/workspace/${id}/t/A11Y-1`);
      await expect(page.getByRole("region", { name: "Properties" })).toBeVisible();
      await expectNoViolations(page, "task full page at 375 px");
      await page.setViewportSize({ width: 1280, height: 720 });
      await settledGoto(page, `/workspace/${id}/p/A11Y/board`);
      await page.getByRole("button", { name: "Add a task to To Do" }).click();
      await expect(page.getByRole("dialog", { name: "A11Y › New task" })).toBeVisible();
      await expectNoViolations(page, "new-task dialog");
    });
  });
}

/* Feature 005 FR-020 and US5 AC3: under reduced motion the drawer and dialog don't slide or fade. */
test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the task drawer and the new-task dialog open without animating", async ({ page }) => {
    await signInAsAdmin(page);
    const id = await openWorkspace(page, FIRST_WORKSPACE);
    await settledGoto(page, `/workspace/${id}/p/A11Y/board?task=A11Y-1`);
    const drawer = page.getByRole("dialog", { name: "Prepare the laptop" });
    await expect(drawer).toBeVisible();
    const still = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("[role=dialog], [role=dialog] ~ *, body > *")].every(
          (el) => Number.parseFloat(getComputedStyle(el).transitionDuration) === 0,
        ),
      );
    expect(await still()).toBe(true);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Add a task to To Do" }).click();
    await expect(page.getByRole("dialog", { name: "A11Y › New task" })).toBeVisible();
    expect(await still()).toBe(true);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});
