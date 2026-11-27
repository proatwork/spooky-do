import "../src/i18n";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SET_SETUP_CODE_COMMAND } from "../src/components/setup/NoCodeNotice";
import { SetupScreen } from "../src/components/setup/SetupScreen";
import type { SetupState } from "../src/lib/guards";

// jsdom has no canvas: the crop itself is covered by crop-image.test.ts.
const CROPPED = new Blob(["cropped"], { type: "image/webp" });
vi.mock("../src/lib/crop-image", () => ({ cropImageToBlob: vi.fn(async () => CROPPED) }));

const WRONG_CODE = "That setup code isn't valid. Check the code you set when deploying.";
const ALREADY_CLAIMED =
  "This deployment was just set up. Sign in with your account, or ask the admin for an invitation.";
const NO_CODE =
  "This deployment has no setup code yet. Set one as a deployment secret, then reload this page.";
const UNEXPECTED = "Something went wrong. Try again.";
const VALID = {
  code: "test-code-123",
  name: "Ana Pop",
  email: "ana@example.com",
  password: "correct horse battery",
};
const CLAIMED_USER = { user: { id: "u1", name: VALID.name, email: VALID.email } };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface Mock {
  states: SetupState[];
  claim?: () => Promise<Response>;
  avatar?: Response;
}

/** Mocks the API: each status request takes the next state, the last one repeats. */
function mockApi({ states, claim, avatar }: Mock) {
  const calls: { url: string; init?: RequestInit | undefined }[] = [];
  let statusIndex = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/api/setup/status")) {
      const state = states[Math.min(statusIndex++, states.length - 1)];
      return json({ state });
    }
    if (url.endsWith("/api/setup/claim") && claim) return claim();
    if (url.endsWith("/api/me/avatar") && avatar) return avatar;
    if (url.endsWith("/api/auth/get-session")) return json(null);
    return json({ code: "NOT_FOUND", message: "Not found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

type Calls = ReturnType<typeof mockApi>;
const indexOf = (calls: Calls, path: string) => calls.findIndex((c) => c.url.endsWith(path));
const countOf = (calls: Calls, path: string) => calls.filter((c) => c.url.endsWith(path)).length;

function renderSetup() {
  const rootRoute = createRootRoute({ component: Outlet });
  const page = (path: string, text: string) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => <p>{text}</p> });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: "/setup", component: SetupScreen }),
    page("/sign-in", "sign-in page"),
    page("/onboarding", "onboarding page"),
  ]);
  const history = createMemoryHistory({ initialEntries: ["/setup"] });
  const router = createRouter({ routeTree, history });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function fillClaimForm(values: Partial<typeof VALID> = {}) {
  const v = { ...VALID, ...values };
  fireEvent.change(screen.getByLabelText("Setup code"), { target: { value: v.code } });
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: v.name } });
  fireEvent.change(screen.getByLabelText("Work email"), { target: { value: v.email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: v.password } });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Create the admin account" }));
}

function pickAvatar() {
  const file = new File(["png"], "avatar.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Avatar (optional)"), { target: { files: [file] } });
}

beforeEach(() => {
  // jsdom has no object URLs; the cropper only needs a string.
  URL.createObjectURL = vi.fn(() => "blob:avatar");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("setup page", () => {
  it("explains how to set a setup code when none is set, with no form", async () => {
    mockApi({ states: ["no_code"] });
    renderSetup();

    expect(await screen.findByText(NO_CODE)).toBeTruthy();
    // Inline steps, not a link: the docs aren't served by the deployment.
    expect(screen.getByRole("heading", { name: "How to set a setup code" })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(SET_SETUP_CODE_COMMAND).textContent).toBe(
      "wrangler secret put SETUP_CODE",
    );
    expect(screen.getByText(/^Reload this page/)).toBeTruthy();
    expect(screen.queryByLabelText("Setup code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create the admin account" })).toBeNull();
  });

  it("shows the intro and the whole claim form on an unclaimed deployment", async () => {
    mockApi({ states: ["unclaimed"] });
    renderSetup();

    expect(
      await screen.findByText(
        "Set up your workspace tool. Enter the setup code you set when deploying to create the first admin account.",
      ),
    ).toBeTruthy();
    for (const label of [
      "Setup code",
      "Your name",
      "Work email",
      "Password",
      "Avatar (optional)",
    ]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Create the admin account" })).toBeTruthy();
  });

  it("shows a wrong code inline with the server's sentence and sends the typed values", async () => {
    const calls = mockApi({
      states: ["unclaimed"],
      claim: async () => json({ code: "SETUP_CODE_INVALID", message: WRONG_CODE }, 400),
    });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm({ code: "wrong-code", email: "  Ana@Example.com " });
    submit();

    expect(await screen.findByText(WRONG_CODE)).toBeTruthy();
    const claim = calls.find((c) => c.url.endsWith("/api/setup/claim"));
    expect(JSON.parse(String(claim?.init?.body))).toEqual({
      ...VALID,
      code: "wrong-code",
      email: "ana@example.com",
    });
  });

  it("checks the password length before calling the server", async () => {
    const calls = mockApi({ states: ["unclaimed"] });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm({ password: "short" });
    submit();

    expect(await screen.findByText("Use at least 12 characters.")).toBeTruthy();
    expect(countOf(calls, "/api/setup/claim")).toBe(0);
  });

  it("shows other server errors with the server's sentence", async () => {
    const message = "Check the highlighted fields.";
    mockApi({
      states: ["unclaimed"],
      claim: async () => json({ code: "VALIDATION_FAILED", message, details: { issues: [] } }, 422),
    });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    submit();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  it("says something went wrong when the request fails", async () => {
    mockApi({ states: ["unclaimed"], claim: () => Promise.reject(new TypeError("offline")) });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    submit();

    expect(await screen.findByText(UNEXPECTED)).toBeTruthy();
  });

  it("switches to the no-code screen when the secret was removed meanwhile", async () => {
    mockApi({
      states: ["unclaimed", "no_code"],
      claim: async () => json({ code: "NO_SETUP_CODE", message: "No setup code." }, 409),
    });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    submit();

    expect(await screen.findByText(NO_CODE)).toBeTruthy();
    expect(screen.queryByLabelText("Setup code")).toBeNull();
  });

  it("sends a second claimer to sign-in with the just-claimed notice", async () => {
    const calls = mockApi({
      states: ["unclaimed", "claimed"],
      claim: async () => json({ code: "ALREADY_CLAIMED", message: ALREADY_CLAIMED }, 409),
    });
    const router = renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    submit();

    expect(await screen.findByText("sign-in page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/sign-in");
    expect(router.state.location.search).toEqual({ notice: "just-claimed" });
    expect(screen.queryByText(ALREADY_CLAIMED)).toBeNull();
    expect(countOf(calls, "/api/setup/status")).toBe(2);
  });

  it("refreshes the session and status after claiming, then goes to onboarding", async () => {
    const calls = mockApi({
      states: ["unclaimed", "claimed"],
      claim: async () => json(CLAIMED_USER, 201),
    });
    const router = renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    submit();

    expect(await screen.findByText("onboarding page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/onboarding");
    expect(countOf(calls, "/api/setup/claim")).toBe(1);
    expect(countOf(calls, "/api/setup/status")).toBe(2);
    expect(indexOf(calls, "/api/auth/get-session")).toBeGreaterThan(
      indexOf(calls, "/api/setup/claim"),
    );
    expect(countOf(calls, "/api/me/avatar")).toBe(0);
  });

  it("uploads the cropped avatar after the claim", async () => {
    const calls = mockApi({
      states: ["unclaimed", "claimed"],
      claim: async () => json(CLAIMED_USER, 201),
      avatar: json({ image: "/api/avatars/u1-abc" }),
    });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    pickAvatar();
    submit();

    expect(await screen.findByText("onboarding page")).toBeTruthy();
    const upload = calls.find((c) => c.url.endsWith("/api/me/avatar"));
    expect(upload?.init?.method).toBe("PUT");
    expect(upload?.init?.body).toBe(CROPPED);
    expect(upload?.init?.headers).toEqual({ "content-type": "image/webp" });
    expect(indexOf(calls, "/api/me/avatar")).toBeGreaterThan(indexOf(calls, "/api/setup/claim"));
  });

  it("still goes to onboarding when the avatar upload is refused", async () => {
    mockApi({
      states: ["unclaimed", "claimed"],
      claim: async () => json(CLAIMED_USER, 201),
      avatar: json({ code: "AVATAR_TYPE", message: "Use a PNG, JPEG or WebP image." }, 415),
    });
    renderSetup();
    await screen.findByLabelText("Setup code");

    fillClaimForm();
    pickAvatar();
    submit();

    expect(await screen.findByText("onboarding page")).toBeTruthy();
  });

  it("refuses an image type the server doesn't accept", async () => {
    mockApi({ states: ["unclaimed"] });
    renderSetup();
    await screen.findByLabelText("Setup code");

    const gif = new File(["gif"], "avatar.gif", { type: "image/gif" });
    fireEvent.change(screen.getByLabelText("Avatar (optional)"), { target: { files: [gif] } });

    expect(await screen.findByText("Use a PNG, JPEG or WebP image.")).toBeTruthy();
    expect(screen.queryByLabelText("Zoom")).toBeNull();
  });
});
