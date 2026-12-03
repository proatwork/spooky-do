/**
 * Feature 007 end to end (quickstart scenarios 1–3, 5, 9, 10): Ana sets up email in Admin with
 * the fake provider (e2e/fake-email.ts), tests and turns it on; Bo's 08:00 comes, the scan sends
 * his digest; its link opens the highlighted comment through sign-in; the body link's page and
 * the one-click header both unsubscribe him without signing in.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { FAKE_EMAIL_PORT } from "./fake-email";
import {
  ADMIN,
  INVITEE_PASSWORD,
  newMemberInNewWorkspace,
  runE2eSql,
  sameOrigin,
  settledGoto,
  signInAsAdmin,
  submitSignIn,
} from "./support";

const FAKE = `http://localhost:${FAKE_EMAIL_PORT}`;
const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * SC-008 with real content (a11y.spec.ts has the empty states and the shell around them, so only
 * the page's own content is checked here, as notifications.spec.ts does). Not in Firefox: axe
 * crashes its page process.
 */
async function expectAccessible(page: Page, screen: string, browserName: string) {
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
/** A digest goes out within a few seconds of the scan: the email queue waits at most 1 s. */
const DELIVERY_LIMIT_MS = 20_000;
const FIVE_MINUTES_MS = 300_000;

interface Captured {
  to: string[];
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

async function captured(page: Page, to: string): Promise<Captured[]> {
  const res = await page.request.get(`${FAKE}/captured?to=${encodeURIComponent(to)}`);
  return (await res.json()) as Captured[];
}

async function setUpEmail(page: Page) {
  await settledGoto(page, "/settings/deployment/email");
  await expect(page.getByRole("heading", { level: 1, name: "Email" })).toBeVisible();
  await page.getByRole("radio", { name: "Resend" }).click();
  await page.getByLabel("API key").fill("re_e2e_key");
  await page.getByLabel("From name").fill("PPM digests");
  await page.getByLabel("From address").fill("digest@example.com");
  // Prefilled with the address in use (US2 scenario 1).
  await expect(page.getByLabel("Deployment address")).toHaveValue(new URL(page.url()).origin);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^(Saved\. Send a test email|Email setup saved\.)/)).toBeVisible();
  await page.getByRole("button", { name: "Send test email" }).click();
  await expect(
    page.getByText(`Test email sent to ${ADMIN.email}. Check your inbox.`),
  ).toBeVisible();
  const turn = page.getByRole("button", { name: /^Turn (on|off)$/ });
  if ((await turn.textContent()) === "Turn on") {
    await turn.click();
    await expect(page.getByText(/^Email is on\./)).toBeVisible();
  }
}

test("a digest goes out at 08:00, opens the comment, and unsubscribes in one click", async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  await signInAsAdmin(page);
  await setUpEmail(page);
  expect((await captured(page, ADMIN.email)).at(-1)?.subject).toMatch(/^Test email from /);

  // Bo, with one unread mention from the last hour.
  const bo = await newMemberInNewWorkspace(browser, page, testInfo, "Digest");
  const base = `/api/workspaces/${bo.workspaceId}`;
  const meRes = await bo.page.request.get("/api/me");
  const me = (await meRes.json()) as { user: { id: string } };
  await bo.page.request.post(`${base}/projects`, {
    data: { name: "Onboarding", key: "ONB" },
    headers: sameOrigin(bo.page),
  });
  await bo.page.request.post(`${base}/projects/ONB/tasks`, {
    data: { title: "Order a laptop" },
    headers: sameOrigin(bo.page),
  });
  const posted = await page.request.post(`${base}/tasks/ONB-1/comments`, {
    data: { body: `Digest check, @[${bo.name}](mention:${me.user.id})` },
    headers: sameOrigin(page),
  });
  expect(posted.status()).toBe(201);
  await expect
    .poll(async () => {
      const res = await bo.page.request.get("/api/me/notifications/unread-count");
      return ((await res.json()) as { unreadCount: number }).unreadCount;
    })
    .toBe(1);

  // Bo's 08:00 has just passed: due a minute ago, the mention two minutes before that.
  const now = Date.now();
  runE2eSql(
    `UPDATE notification SET last_event_at = last_event_at - 180000, first_event_at = first_event_at - 180000 WHERE user_id = '${me.user.id}';
     UPDATE "user" SET "digestFrequency" = 'daily', "digestDueAt" = ${now - 60_000} WHERE id = '${me.user.id}';`,
  );
  // The minute cron scans on every fifth minute; wrangler's handler takes `time` in ms.
  const fifthMinute = Math.floor(now / FIVE_MINUTES_MS) * FIVE_MINUTES_MS;
  const scan = await page.request.get(
    `/cdn-cgi/handler/scheduled?cron=${encodeURIComponent("* * * * *")}&time=${fifthMinute}`,
  );
  expect(scan.ok()).toBe(true);

  await expect
    .poll(async () => (await captured(page, bo.email)).length, { timeout: DELIVERY_LIMIT_MS })
    .toBe(1);
  // Admin → Email with a setup and log entries; Bo's profile with digests and the email column.
  await settledGoto(page, "/settings/deployment/email");
  await expect(page.getByRole("table", { name: /^Emails sent in the last 30 days/ })).toBeVisible();
  await expectAccessible(page, "admin email", browserName);
  await settledGoto(bo.page, "/settings/account");
  await expect(bo.page.getByRole("columnheader", { name: "Email digest" })).toBeVisible();
  await expect(bo.page.getByText(/^Next digest: .+ at 08:00$/)).toBeVisible();
  await expectAccessible(bo.page, "profile with digests", browserName);
  const [digest] = await captured(page, bo.email);
  if (!digest) throw new Error("no digest");
  expect(digest.subject).toMatch(/^1 update in .+ since yesterday$/);
  expect(digest.text).toContain("mentioned you in a comment");
  expect(digest.text).toContain("ONB-1 Order a laptop");
  expect(digest.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");

  // The entry's link, signed out: sign-in keeps the highlight (FR-017, SC-002).
  const link = /(http\S+\/t\/ONB-1\?highlight=\S+)/.exec(digest.text)?.[1];
  if (!link) throw new Error(`no entry link in: ${digest.text}`);
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(link);
  await expect(visitor).toHaveURL(/\/sign-in\?next=/);
  await submitSignIn(visitor, bo.email, INVITEE_PASSWORD);
  await expect(visitor).toHaveURL(/\/t\/ONB-1\?highlight=/);
  await expect(visitor.locator("li[id^='timeline-entry-'].outline-accent")).toContainText(
    "Digest check",
  );
  await context.close();

  // The body link opens a page that changes nothing until its button (FR-025).
  const pageLink = /(http\S+\/unsubscribe\/\S+)/.exec(digest.text)?.[1];
  if (!pageLink) throw new Error("no unsubscribe link");
  const signedOut = await browser.newContext();
  const unsub = await signedOut.newPage();
  await unsub.goto(pageLink);
  await expect(
    unsub.getByRole("heading", { name: /^Stop digest emails from .+\?$/ }),
  ).toBeVisible();
  await expectAccessible(unsub, "unsubscribe", browserName);
  const digestSetting = async () =>
    ((await (await bo.page.request.get("/api/me/digest")).json()) as { frequency: string })
      .frequency;
  expect(await digestSetting()).toBe("daily");
  await unsub.getByRole("button", { name: "Unsubscribe from digests" }).click();
  await expect(
    unsub.getByText(
      "You won't get digest emails any more. You can turn them back on in your profile.",
    ),
  ).toBeVisible();
  expect(await digestSetting()).toBe("off");
  await signedOut.close();

  // Back on, then the mail app's one-click header turns it off again, from another origin.
  await bo.page.request.put("/api/me/digest", {
    data: { frequency: "weekly" },
    headers: sameOrigin(bo.page),
  });
  const header = /<([^>]+)>/.exec(digest.headers["List-Unsubscribe"] ?? "")?.[1];
  if (!header) throw new Error("no List-Unsubscribe URL");
  const oneClick = await page.request.post(header, {
    form: { "List-Unsubscribe": "One-Click" },
    headers: { origin: "https://mail.example.net" },
  });
  expect(oneClick.status()).toBe(204);
  expect(await digestSetting()).toBe("off");
});
