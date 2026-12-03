/**
 * Shared constants and steps for the browser tests. One server and one database serve the whole
 * run (playwright.config.ts): us1-claim claims the deployment first, then the P1 journey runs,
 * then every browser project runs the remaining specs against that same database. So:
 * - the admin below exists from us1-claim onwards, and
 * - anything a spec creates must be unique per project (`unique()`), or the second browser hits
 *   NAME_TAKEN or ALREADY_MEMBER.
 */
import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, type TestInfo } from "@playwright/test";

/** The deployment admin created by us1-claim.spec.ts. */
export const ADMIN = {
  name: "Ana Pop",
  email: "ana@example.com",
  password: "correct horse battery staple",
};
/** The workspace us1-claim creates during onboarding. */
export const FIRST_WORKSPACE = "Engineering";
/** A password that passes FR-008a, for invitees. */
export const INVITEE_PASSWORD = "invitee password 123";

export const SIGN_IN_FAILED = "Email or password is incorrect.";
export const NO_EMAIL_NOTICE =
  /^Email isn't set up, so send this link to .+ yourself\. It expires on .+\.$/;
export const WORKSPACE_PATH = /\/workspace\/([^/?#]+)/;

/** The e2e D1 state lives here, relative to apps/server (see playwright.config.ts). */
const E2E_PERSIST_DIR = ".wrangler/e2e";

/** A suffix unique to this browser project and run, for names and emails. */
export function unique(testInfo: TestInfo): string {
  return `${testInfo.project.name}-${Date.now().toString(36)}`;
}

export function uniqueEmail(prefix: string, testInfo: TestInfo): string {
  return `${prefix}+${unique(testInfo)}@example.com`;
}

/** Fills and submits the sign-in form, and waits for the server's answer. */
export async function submitSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/auth/sign-in/email")),
    page.getByRole("button", { name: "Sign in" }).click(),
  ]);
}

export async function signIn(page: Page, email: string, password: string) {
  await settledGoto(page, "/sign-in");
  await submitSignIn(page, email, password);
  await expect(page).not.toHaveURL(/\/sign-in/);
  // Landing redirects again (/ → the workspace); let it finish so the next goto isn't interrupted.
  await page.waitForLoadState("networkidle");
}

export const signInAsAdmin = (page: Page) => signIn(page, ADMIN.email, ADMIN.password);

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

/** The workspace id in the current URL. */
export function workspaceIdFromUrl(page: Page): string {
  const id = WORKSPACE_PATH.exec(new URL(page.url()).pathname)?.[1];
  if (!id) throw new Error(`Not on a workspace page: ${page.url()}`);
  return id;
}

/** Opens a workspace through the switcher and returns its id. */
export async function openWorkspace(page: Page, name: string): Promise<string> {
  await page.getByRole("button", { name: "Switch workspace" }).click();
  // Feature 002: the switcher's list is a combobox, so its rows are options, not menu items.
  await page.getByRole("option", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return workspaceIdFromUrl(page);
}

/** Invites from the open workspace's Members page and returns the link shown to copy. */
export async function inviteFromMembersPage(page: Page, email: string): Promise<string> {
  // Feature 016: Settings at the bottom of the sidebar, then Members under the workspace heading.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Members", exact: true }).click();
  await page.getByRole("button", { name: "Invite people" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email", { exact: true }).fill(email);
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await expect(dialog.getByText(NO_EMAIL_NOTICE)).toContainText(email);
  const link = await dialog.getByLabel("Invitation link").inputValue();
  await dialog.getByRole("button", { name: "Close" }).click();
  return link;
}

/** Registers from an invitation link in a fresh browser context, as a new person. */
export async function acceptAsNewPerson(browser: Browser, link: string, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(INVITEE_PASSWORD);
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(page).toHaveURL(WORKSPACE_PATH);
  return { context, page };
}

/** Opens a link in a fresh, signed-out browser context. */
export async function openSignedOut(browser: Browser, link: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  return { context, page };
}

/** Runs SQL straight against the e2e database, for state no API can set. */
export function runE2eSql(sql: string) {
  execFileSync(
    "pnpm",
    [
      "--filter",
      "@ppm/server",
      "exec",
      "wrangler",
      "d1",
      "execute",
      "DB",
      "--local",
      "--persist-to",
      E2E_PERSIST_DIR,
      "--command",
      sql,
    ],
    { stdio: "pipe" },
  );
}

/**
 * Moves an invitation's expiry into the past, straight in the e2e database: there's no API for
 * it, and the server evaluates expiry lazily on read (data-model.md `invitation.expires_at`).
 */
export function expireInvitation(invitationId: string) {
  if (!/^[\w-]+$/.test(invitationId)) throw new Error(`Unexpected invitation id: ${invitationId}`);
  runE2eSql(
    `UPDATE invitation SET "expiresAt" = '2000-01-01T00:00:00.000Z' WHERE id = '${invitationId}'`,
  );
}

/**
 * Records a passing "Test" for a provider, as the real callback would after a Google round trip
 * that CI can't make (tasks.md T142). Enabling checks this on the server.
 */
export function markProviderTestPassed(provider: "google" | "microsoft", message: string) {
  if (!/^[\w .,'-]+$/.test(message)) throw new Error(`Unexpected message: ${message}`);
  runE2eSql(
    `UPDATE sign_in_provider SET last_test_ok = 1, last_test_at = ${Date.now()}, last_test_message = '${message.replace(/'/g, "''")}' WHERE provider = '${provider}'`,
  );
}

/** Headers for a cookie-authenticated API write from `page` (the server checks Origin, R17). */
export function sameOrigin(page: Page) {
  return { origin: new URL(page.url()).origin };
}

/**
 * Adds a task to a board column through its "+" and the new-task dialog (feature 005), and waits
 * for its card. New tasks go to the top of the column.
 */
export async function addTaskToColumn(page: Page, column: string, title: string) {
  await page.getByRole("button", { name: `Add a task to ${column}` }).click();
  const dialog = page.getByRole("dialog", { name: /› New task$/ });
  const field = dialog.getByRole("textbox", { name: "Task title" });
  // The dialog moves focus into itself a moment after opening; typing before then can be lost.
  await expect(field).toBeFocused();
  await field.fill(title);
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog).toHaveCount(0);
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await expect(page.getByRole("link", { name: new RegExp(` ${escaped}$`) })).toBeVisible();
}

const requestLogs = new WeakMap<Page, string[]>();

/**
 * Starts recording every request and WebSocket `page` opens (feature 005 SC-006). Call it before
 * the screens under test load, then `expectOnlySameOrigin(page)` once they have.
 */
export function recordRequests(page: Page) {
  const urls: string[] = [];
  requestLogs.set(page, urls);
  page.on("request", (request) => urls.push(request.url()));
  // WebSockets don't pass through "request": the live hub's socket must be the deployment's too.
  page.on("websocket", (socket) => urls.push(socket.url()));
}

/** Fails if any recorded request left the deployment: icons and fonts must come from it. */
export function expectOnlySameOrigin(page: Page) {
  const urls = requestLogs.get(page);
  if (!urls) throw new Error("Call recordRequests(page) before navigating.");
  const origin = new URL(page.url()).origin;
  const outside = urls.filter((url) => /^(https?|wss?):/.test(url) && !sameOriginAs(url, origin));
  expect(outside, "requests to other sites").toEqual([]);
}

function sameOriginAs(url: string, origin: string): boolean {
  const { protocol, host } = new URL(url);
  const own = new URL(origin);
  return host === own.host && protocol.replace("ws", "http") === own.protocol;
}

/**
 * Sets up a member through the API: a new workspace, an invitation and its acceptance in a fresh
 * browser context. `admin` must be signed in as the deployment admin.
 */
export async function newMemberInNewWorkspace(
  browser: Browser,
  admin: Page,
  testInfo: TestInfo,
  label: string,
  opts: { email?: string } = {},
) {
  const suffix = unique(testInfo);
  const workspaceName = `${label} ${suffix}`;
  const created = await admin.request.post("/api/workspaces", {
    data: { name: workspaceName },
    headers: sameOrigin(admin),
  });
  expect(created.status()).toBe(201);
  const workspaceId = ((await created.json()) as { workspace: { id: string } }).workspace.id;
  const email = opts.email ?? uniqueEmail(label.toLowerCase().replace(/\W+/g, "-"), testInfo);
  const invited = await admin.request.post(`/api/workspaces/${workspaceId}/invitations`, {
    data: { email, role: "member" },
    headers: sameOrigin(admin),
  });
  expect(invited.status()).toBe(201);
  const { link } = (await invited.json()) as { link: string };
  const name = `${label} Member ${suffix}`;
  const member = await acceptAsNewPerson(browser, link, name);
  return { ...member, name, email, workspaceId, workspaceName };
}

/** The invitation id at the end of an invitation link. */
export function invitationIdFromLink(link: string): string {
  const id = new URL(link).pathname.split("/").at(-1);
  if (!id) throw new Error(`Not an invitation link: ${link}`);
  return id;
}

/**
 * Reloads once the app's own client-side navigation (landing redirects) has settled: Firefox
 * aborts a reload that overlaps one (NS_BINDING_ABORTED).
 */
/** Like settledReload, for page.goto (WebKit reports "Frame load interrupted"). */
export async function settledGoto(page: Page, url: string) {
  await page.waitForLoadState("networkidle");
  await page.goto(url);
}

export async function settledReload(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.reload();
}

/**
 * Seeds `count` tasks into a project straight in the e2e database (feature 003 SC-002), spread
 * over the starter template's three columns, far faster than the API.
 */
export function seedTasks(workspaceId: string, projectId: string, userId: string, count: number) {
  for (const id of [workspaceId, projectId, userId]) {
    if (!/^[A-Za-z0-9]+$/.test(id)) throw new Error(`Unexpected id: ${id}`);
  }
  if (!Number.isInteger(count) || count < 1) throw new Error(`Unexpected count: ${count}`);
  runE2eSql(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
     INSERT INTO task (id, workspace_id, project_id, number, title, column_id, status_category,
       rank, created_by, updated_by, created_at, updated_at)
     SELECT 'seed' || i || '${projectId}', '${workspaceId}', '${projectId}', i, 'Seeded task ' || i,
       CASE i % 3 WHEN 0 THEN 'wfc_todo' WHEN 1 THEN 'wfc_in_progress' ELSE 'wfc_done' END,
       CASE i % 3 WHEN 0 THEN 'todo' WHEN 1 THEN 'in_progress' ELSE 'done' END,
       printf('a%08d', i), '${userId}', '${userId}', 0, 0
     FROM n;
     UPDATE project SET next_task_number = ${count + 1} WHERE id = '${projectId}';`,
  );
}

/**
 * Waits for a keyboard drag to be ready for arrow keys. dnd-kit attaches its key listener in a
 * `setTimeout` after pickup, so the "picked up" announcement can appear a few milliseconds before
 * the first arrow key would be heard. People are never that fast; tests are.
 */
export async function afterPickup(page: Page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
}

/**
 * Seeds a long history straight in the e2e database (feature 004 SC-002): on `taskId`, `events`
 * change records of which every fifth is a comment (so 2,500 gives 2,000 changes and 500
 * comments); and on `projectTaskId`, `projectEvents` more, for the project's activity. One
 * recursive `INSERT … SELECT` each, with distinct per-task sequences after the task's creation.
 * The history is old, so it's already delivered: the outbox drain (feature 006) never fans it out.
 */
export function seedHistory(opts: {
  workspaceId: string;
  projectId: string;
  userId: string;
  taskId: string;
  events: number;
  projectTaskId: string;
  projectEvents: number;
}) {
  const { workspaceId, projectId, userId, taskId, projectTaskId } = opts;
  for (const id of [workspaceId, projectId, userId, taskId, projectTaskId]) {
    if (!/^[A-Za-z0-9]+$/.test(id)) throw new Error(`Unexpected id: ${id}`);
  }
  for (const n of [opts.events, opts.projectEvents]) {
    if (!Number.isInteger(n) || n < 1) throw new Error(`Unexpected count: ${n}`);
  }
  // Older than anything the test does next, newest last.
  const base = Date.now() - opts.events - opts.projectEvents - 60_000;
  const events = (subject: string, count: number, start: number, comments: boolean) => `
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
    INSERT INTO change_event (id, workspace_id, project_id, subject_type, subject_id, sequence,
      action, actor_id, via, changes, created_at, delivered_at)
    SELECT lower(hex(randomblob(16))), '${workspaceId}', '${projectId}', 'task', '${subject}',
      i + 1,
      CASE WHEN ${comments ? 1 : 0} AND i % 5 = 0 THEN 'comment.created' ELSE 'task.updated' END,
      '${userId}', 'app',
      CASE WHEN ${comments ? 1 : 0} AND i % 5 = 0
        THEN json_object('commentId', 'sc' || i || '${subject}')
        ELSE json_object('priority', CASE i % 2 WHEN 0 THEN 'high' ELSE 'low' END) END,
      ${start} + i, ${start} + i
    FROM n;`;
  runE2eSql(`
    ${events(projectTaskId, opts.projectEvents, base, false)}
    ${events(taskId, opts.events, base + opts.projectEvents, true)}
    WITH RECURSIVE n(i) AS (SELECT 5 UNION ALL SELECT i + 5 FROM n WHERE i + 5 <= ${opts.events})
    INSERT INTO comment (id, workspace_id, project_id, task_id, author_id, body, created_at)
    SELECT 'sc' || i || '${taskId}', '${workspaceId}', '${projectId}', '${taskId}', '${userId}',
      'Seeded comment ' || i, ${base + opts.projectEvents} + i
    FROM n;
    UPDATE task SET comment_count = ${Math.floor(opts.events / 5)} WHERE id = '${taskId}';`);
}

/**
 * Feature 006 SC-004: `count` notifications for `userId` on `taskId`, every other one unread, each
 * covering the change `changeEventId`, plus assignments to every open task of `projectId`.
 */
export function seedNotifications(opts: {
  workspaceId: string;
  projectId: string;
  userId: string;
  taskId: string;
  changeEventId: string;
  count: number;
}) {
  const { workspaceId, projectId, userId, taskId, changeEventId, count } = opts;
  for (const id of [workspaceId, projectId, userId, taskId, changeEventId]) {
    if (!/^[A-Za-z0-9]+$/.test(id)) throw new Error(`Unexpected id: ${id}`);
  }
  if (!Number.isInteger(count) || count < 1) throw new Error(`Unexpected count: ${count}`);
  // Written after the person joined, so the membership filter shows them (research R6).
  const now = Date.now() + 1_000;
  runE2eSql(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
     INSERT INTO notification (id, user_id, workspace_id, task_id, kind, first_event_at,
       last_event_at, event_count, read_at, ever_read, created_at)
     SELECT 'pn' || i || '${userId}', '${userId}', '${workspaceId}', '${taskId}', 'update',
       ${now} - i * 1000, ${now} - i * 1000, 1,
       CASE i % 2 WHEN 0 THEN ${now} ELSE NULL END, CASE i % 2 WHEN 0 THEN 1 ELSE 0 END, ${now}
     FROM n;
     INSERT INTO notification_event (notification_id, change_event_id, reason, at)
     SELECT id, '${changeEventId}', 'status', last_event_at FROM notification
     WHERE id LIKE 'pn%${userId}';
     INSERT OR IGNORE INTO task_assignee (task_id, user_id, assigned_by, assigned_at)
     SELECT id, '${userId}', '${userId}', 0 FROM task
     WHERE project_id = '${projectId}' AND status_category NOT IN ('done', 'cancelled');`,
  );
}

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * axe on the page's own content (`#content`) once it has settled, as email.spec.ts and
 * notifications.spec.ts check theirs. Skipped in Firefox, where axe crashes its page process.
 */
export async function expectContentAccessible(page: Page, screen: string, browserName: string) {
  if (browserName === "firefox") return;
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const { violations } = await new AxeBuilder({ page })
    .include("#content")
    .withTags(WCAG_22_AA)
    .exclude("[data-base-ui-focus-guard]")
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    `${screen}: axe violations`,
  ).toEqual([]);
}
