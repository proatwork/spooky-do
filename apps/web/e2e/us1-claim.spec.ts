/**
 * User Story 1: claim a fresh deployment (spec scenarios 1–4, FR-001–FR-003a, FR-008b).
 * The no-code screen (scenario 6) needs a server without SETUP_CODE, so it's covered by
 * test/setup-page.test.tsx instead.
 */
import { expect, type Page, test } from "@playwright/test";
import { E2E_SETUP_CODE } from "../playwright.config";
import { ADMIN, FIRST_WORKSPACE as WORKSPACE_NAME } from "./support";

const WRONG_CODE = "That setup code isn't valid. Check the code you set when deploying.";
/** A 1×1 PNG, enough to exercise the crop and upload path. */
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
const AVATAR_PATH = /^\/api\/avatars\//;

// The deployment can be claimed once, and every browser project shares one server and database,
// so only one project runs the claim: the "claim" project in playwright.config.ts, which every
// other project depends on. The tests build on each other, in order.
test.skip(({ browserName }) => browserName !== "chromium", "The claim succeeds only once per run");
test.describe.configure({ mode: "serial" });

async function fillClaimForm(page: Page, code: string) {
  await page.getByLabel("Setup code").fill(code);
  await page.getByLabel("Your name").fill(ADMIN.name);
  await page.getByLabel("Work email").fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
}

test("an unclaimed deployment shows only the setup screen and refuses a wrong code", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(
    page.getByText(
      "Set up your workspace tool. Enter the setup code you set when deploying to create the first admin account.",
    ),
  ).toBeVisible();

  await fillClaimForm(page, "wrong-code");
  await page.getByRole("button", { name: "Create the admin account" }).click();

  await expect(page.getByText(WRONG_CODE)).toBeVisible();
  await expect(page).toHaveURL(/\/setup$/);
});

test("claiming with an avatar leads through onboarding", async ({ page }) => {
  await page.goto("/setup");
  await fillClaimForm(page, E2E_SETUP_CODE);
  await page.getByLabel("Avatar (optional)").setInputFiles({
    name: "avatar.png",
    mimeType: "image/png",
    buffer: Buffer.from(TINY_PNG_BASE64, "base64"),
  });
  const zoom = page.getByLabel("Zoom");
  await expect(zoom).toBeVisible();
  await zoom.fill("1.5");
  await page.getByRole("button", { name: "Create the admin account" }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  const me = await (await page.request.get("/api/me")).json();
  expect(me.user.image).toMatch(AVATAR_PATH);

  await expect(page.getByRole("heading", { name: "Create your first workspace" })).toBeVisible();
  await page.getByLabel("Workspace name").fill(WORKSPACE_NAME);
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page.getByRole("heading", { name: "Invite your colleagues" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();

  await expect(page.getByRole("heading", { name: "You're all set." })).toBeVisible();
  const after = await (await page.request.get("/api/me")).json();
  expect(after.workspaces.map((w: { name: string }) => w.name)).toContain(WORKSPACE_NAME);
});

test("once claimed, the setup screen and the code are gone", async ({ page }) => {
  await page.goto("/setup");
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/sign-in/);

  const reuse = await page.request.post("/api/setup/claim", {
    data: {
      code: E2E_SETUP_CODE,
      name: "Bo Li",
      email: "bo@example.com",
      password: "another long one",
    },
  });
  expect(reuse.status()).toBe(409);
  expect((await reuse.json()).code).toBe("ALREADY_CLAIMED");
});
