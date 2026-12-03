/**
 * Google and Microsoft sign-in (spec User Story 4): the admin settings page (write-only secret,
 * Test popup result, Enable gated on a passing test, the disable dialog) and the provider buttons
 * on the sign-in and invitation pages.
 */
import "../src/i18n";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvitationView } from "../src/components/invitation/InvitationView";
import type { PublicInvitation } from "../src/lib/invitation";
import {
  PROVIDER_TEST_MESSAGE,
  type ProviderSettings,
  readProviderTestResult,
} from "../src/lib/providers";
import { goTo } from "../src/lib/redirect";
import { Route as AdminSignInRoute } from "../src/routes/_app/settings/deployment/sign-in";
import { Route as SignInRoute } from "../src/routes/sign-in";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

vi.mock("../src/lib/redirect", () => ({ goTo: vi.fn() }));

const SECRET_SAVED = "Secret saved. It can't be shown again; enter a new one only to replace it.";
const WORKS = "Google sign-in works.";
const REJECTED = "Google rejected the credentials: invalid_client. Check the client ID and secret.";
const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth?state=test";

const GOOGLE: ProviderSettings = {
  provider: "google",
  enabled: false,
  clientId: "gid.apps.googleusercontent.com",
  hasSecret: true,
  microsoftTenantId: null,
  pending: false,
  lastTest: null,
};
const MICROSOFT: ProviderSettings = {
  ...GOOGLE,
  provider: "microsoft",
  clientId: null,
  hasSecret: false,
};

function component(route: { options: { component?: unknown } }) {
  const c = route.options.component;
  if (!c) throw new Error("route has no component");
  return c as () => React.ReactNode;
}

function renderAdmin(
  handlers: Handlers = {},
  providers: () => ProviderSettings[] = () => [GOOGLE, MICROSOFT],
) {
  const calls = mockFetch({ "GET /api/admin/providers": () => json(providers()), ...handlers });
  renderRoutes({ "/": component(AdminSignInRoute) }, "/");
  return calls;
}

async function card(name: "Google" | "Microsoft") {
  const heading = await screen.findByRole("heading", { name, level: 2 });
  const section = heading.closest("section");
  if (!section) throw new Error(`no card for ${name}`);
  return within(section);
}

function postResult(data: unknown, origin = window.location.origin) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data, origin }));
  });
}

let popup: { location: { href: string }; close: () => void; closed: boolean };

beforeEach(() => {
  popup = { location: { href: "about:blank" }, close: vi.fn(), closed: false };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(goTo).mockReset();
});

describe("test popup message", () => {
  const origin = "https://ppm.test";

  it("reads a result posted from our own origin", () => {
    expect(
      readProviderTestResult(
        { origin, data: { type: PROVIDER_TEST_MESSAGE, ok: true, message: WORKS } },
        origin,
      ),
    ).toEqual({ ok: true, message: WORKS });
  });

  it("ignores other origins, other message types and malformed data", () => {
    const data = { type: PROVIDER_TEST_MESSAGE, ok: true, message: WORKS };
    expect(readProviderTestResult({ origin: "https://evil.test", data }, origin)).toBeNull();
    expect(readProviderTestResult({ origin, data: { ...data, type: "other" } }, origin)).toBeNull();
    expect(
      readProviderTestResult({ origin, data: { type: PROVIDER_TEST_MESSAGE } }, origin),
    ).toBeNull();
    expect(readProviderTestResult({ origin, data: "ppm-provider-test" }, origin)).toBeNull();
    expect(readProviderTestResult({ origin, data: null }, origin)).toBeNull();
  });
});

describe("admin sign-in settings", () => {
  it("never shows the saved secret, only that one is saved (SC-006)", async () => {
    renderAdmin();
    const google = await card("Google");

    expect(google.getByText(SECRET_SAVED)).toBeTruthy();
    expect((google.getByLabelText("Client secret") as HTMLInputElement).value).toBe("");
    expect((google.getByLabelText("Client ID") as HTMLInputElement).value).toBe(GOOGLE.clientId);
    expect((await card("Microsoft")).queryByText(SECRET_SAVED)).toBeNull();
  });

  it("sends the secret only when a new one is typed", async () => {
    const calls = renderAdmin({
      "PUT /api/admin/providers/google": () => json({ provider: "google", pending: false }),
    });
    const google = await card("Google");

    fireEvent.click(google.getByRole("button", { name: "Save credentials" }));
    await screen.findByText("Credentials saved. Run a test before enabling.");
    fireEvent.change(google.getByLabelText("Client secret"), { target: { value: "new-secret" } });
    fireEvent.click(google.getByRole("button", { name: "Save credentials" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/admin/providers/google")).toHaveLength(2),
    );

    const bodies = callsTo(calls, "PUT", "/api/admin/providers/google").map((c) => c.body);
    expect(bodies).toEqual([
      { clientId: GOOGLE.clientId },
      { clientId: GOOGLE.clientId, clientSecret: "new-secret" },
    ]);
  });

  it("asks for a Microsoft tenant ID in GUID form, with the verification note", async () => {
    const calls = renderAdmin();
    const microsoft = await card("Microsoft");
    expect(microsoft.getByText(/Microsoft doesn't confirm email addresses/)).toBeTruthy();

    fireEvent.change(microsoft.getByLabelText("Client ID"), { target: { value: "mid" } });
    fireEvent.change(microsoft.getByLabelText("Client secret"), { target: { value: "s" } });
    fireEvent.change(microsoft.getByLabelText("Company tenant ID (optional)"), {
      target: { value: "not-a-guid" },
    });
    fireEvent.click(microsoft.getByRole("button", { name: "Save credentials" }));

    expect(await microsoft.findByText(/Enter the tenant ID as a GUID/)).toBeTruthy();
    expect(callsTo(calls, "PUT", "/api/admin/providers/microsoft")).toHaveLength(0);
  });

  it("blocks Enable until a test passed", async () => {
    renderAdmin();
    const google = await card("Google");
    expect(google.getByRole("button", { name: "Enable" }).hasAttribute("disabled")).toBe(true);
    expect(google.getByText("Run a successful test before enabling.")).toBeTruthy();
  });

  it("enables after a passing test", async () => {
    const tested = { ...GOOGLE, lastTest: { at: 1, ok: true, message: WORKS } };
    let providers = [tested, MICROSOFT];
    const calls = renderAdmin(
      {
        "POST /api/admin/providers/google/enable": () => {
          providers = [{ ...tested, enabled: true }, MICROSOFT];
          return json({ provider: "google" });
        },
      },
      () => providers,
    );
    const google = await card("Google");
    fireEvent.click(google.getByRole("button", { name: "Enable" }));

    expect(await google.findByText("Google sign-in is on.")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/providers/google/enable")).toHaveLength(1);
    expect(await google.findByRole("button", { name: "Disable" })).toBeTruthy();
  });

  it("opens the test in a popup and shows the result it posts back", async () => {
    const open = vi.fn(() => popup);
    vi.stubGlobal("open", open);
    let providers = [GOOGLE, MICROSOFT];
    const calls = renderAdmin(
      {
        "POST /api/admin/providers/google/test": () => {
          // The callback page records the result on the server before posting it.
          providers = [{ ...GOOGLE, lastTest: { at: 2, ok: true, message: WORKS } }, MICROSOFT];
          return json({ authorizeUrl: AUTHORIZE_URL });
        },
      },
      () => providers,
    );
    const google = await card("Google");

    fireEvent.click(google.getByRole("button", { name: "Test" }));
    // Opened inside the click, before the request, so it isn't blocked.
    expect(open).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(popup.location.href).toBe(AUTHORIZE_URL));
    expect(google.getByText("Finish signing in in the test window…")).toBeTruthy();

    postResult({ type: "ppm-provider-test", ok: true, message: WORKS }, "https://evil.test");
    expect(google.queryByText(WORKS)).toBeNull();

    const before = callsTo(calls, "GET", "/api/admin/providers").length;
    postResult({ type: "ppm-provider-test", ok: true, message: WORKS });

    expect(await google.findByText(WORKS)).toBeTruthy();
    await vi.waitFor(() =>
      expect(callsTo(calls, "GET", "/api/admin/providers").length).toBeGreaterThan(before),
    );
    await vi.waitFor(() =>
      expect(google.getByRole("button", { name: "Enable" }).hasAttribute("disabled")).toBe(false),
    );
  });

  it("shows a failed test as an error that says what to fix", async () => {
    vi.stubGlobal(
      "open",
      vi.fn(() => popup),
    );
    renderAdmin({
      "POST /api/admin/providers/google/test": () => json({ authorizeUrl: AUTHORIZE_URL }),
    });
    const google = await card("Google");

    fireEvent.click(google.getByRole("button", { name: "Test" }));
    await vi.waitFor(() => expect(popup.location.href).toBe(AUTHORIZE_URL));
    postResult({ type: "ppm-provider-test", ok: false, message: REJECTED });

    expect((await google.findByText(REJECTED)).getAttribute("role")).toBe("alert");
    expect(google.getByRole("button", { name: "Enable" }).hasAttribute("disabled")).toBe(true);
  });

  it("says so when the browser blocks the popup", async () => {
    vi.stubGlobal(
      "open",
      vi.fn(() => null),
    );
    const calls = renderAdmin();
    fireEvent.click((await card("Google")).getByRole("button", { name: "Test" }));

    expect(await screen.findByText(/Your browser blocked the test window/)).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/providers/google/test")).toHaveLength(0);
  });

  it("states the provider-only count before disabling, and can end their sessions", async () => {
    const enabled = { ...GOOGLE, enabled: true, lastTest: { at: 1, ok: true, message: WORKS } };
    const calls = renderAdmin(
      {
        "GET /api/admin/providers/google/provider-only-users": () => json({ count: 3 }),
        "POST /api/admin/providers/google/disable": () =>
          json({ provider: "google", providerOnlyUsers: 3, sessionsEnded: 4 }),
      },
      () => [enabled, MICROSOFT],
    );
    fireEvent.click((await card("Google")).getByRole("button", { name: "Disable" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(
      dialog.getByText(
        "3 people sign in only with Google. They'll need another method next time. End their sessions now?",
      ),
    ).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Turn off and end their sessions" }));

    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/admin/providers/google/disable")[0]?.body).toEqual({
        endSessionsOfProviderOnlyUsers: true,
      }),
    );
    expect(await screen.findByText("Google sign-in is off.")).toBeTruthy();
  });
});

describe("provider buttons", () => {
  it("shows enabled providers on sign-in and leaves for the provider", async () => {
    const calls = mockFetch({
      "GET /api/setup/providers": () => json({ providers: ["google"] }),
      "POST /api/auth/sign-in/social": () => json({ url: AUTHORIZE_URL, redirect: false }),
    });
    renderRoutes({ "/sign-in": component(SignInRoute) }, "/sign-in");

    fireEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));

    await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith(AUTHORIZE_URL));
    expect(callsTo(calls, "POST", "/api/auth/sign-in/social")[0]?.body).toEqual({
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: "/sign-in",
      requestSignUp: true,
      disableRedirect: true,
    });
    expect(screen.queryByRole("button", { name: "Continue with Microsoft" })).toBeNull();
    expect(screen.getByRole("link", { name: "Forgot your password?" }).getAttribute("href")).toBe(
      "/reset-password",
    );
  });

  it("accepts an invitation with a provider", async () => {
    const calls = mockFetch({
      "POST /api/invitations/inv1/accept/social": () => json({ redirectUrl: AUTHORIZE_URL }),
    });
    const invitation: PublicInvitation = {
      status: "pending",
      workspaceName: "HR",
      inviterName: "Ana Pop",
      email: "bo@example.com",
      role: "member",
      expiresAt: "2026-12-04T00:00:00.000Z",
      hasAccount: false,
      providers: ["microsoft"],
    };
    renderRoutes(
      {
        "/": () => <InvitationView invitationId="inv1" invitation={invitation} signedIn={false} />,
      },
      "/",
    );

    fireEvent.click(await screen.findByRole("button", { name: "Continue with Microsoft" }));

    await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith(AUTHORIZE_URL));
    expect(callsTo(calls, "POST", "/api/invitations/inv1/accept/social")[0]?.body).toEqual({
      provider: "microsoft",
    });
    // Registering with a password stays available.
    expect(screen.getByRole("button", { name: "Create account and join" })).toBeTruthy();
  });
});
