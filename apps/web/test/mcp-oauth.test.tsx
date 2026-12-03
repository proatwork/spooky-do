/**
 * Feature 013 (MCP server) in the web app: the consent page (User Story 1, FR-001), sign-in
 * resuming an AI client's OAuth flow (research R11), and Connected apps (US1 scenario 4, FR-004).
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "../src/components/sign-in/SignInForm";
import { signedOAuthQuery } from "../src/lib/oauth";
import { signInWithProvider } from "../src/lib/providers";
import { goTo } from "../src/lib/redirect";
import { callsTo, type Handlers, json, mockFetch, renderApp, renderRoutes } from "./helpers";
import { projectHandlers } from "./support/projects";

vi.mock("../src/lib/redirect", () => ({ goTo: vi.fn() }));

const SESSION = {
  user: { id: "u1", name: "Ana", email: "ana@example.com", image: null },
  session: { id: "s1" },
};
// What the provider sends people to the consent page with, signature last. `state=1.0` and
// `%20` are what a parse-and-rewrite would change (`1`, `+`), breaking the signature.
const QUERY =
  "response_type=code&client_id=c1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&scope=ppm%20offline_access&state=1.0&exp=1&ba_param=client_id&sig=ab%2Bc%3D";
const NO_WORKSPACE =
  "You aren't a member of any workspace yet, so an AI client would have nothing to work with.";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(goTo).mockClear();
  window.history.replaceState(null, "", "/");
});

/** Opens `path` as a page load would: the browser's address holds the exact bytes. */
function open(path: string) {
  window.history.replaceState(null, "", path);
  return renderApp(path);
}

function consentPage(handlers: Handlers) {
  const calls = mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () => json(SESSION),
    ...handlers,
  });
  open(`/oauth/consent?${QUERY}`);
  return calls;
}

describe("/oauth/consent", () => {
  it("names the client and where it returns, and allows with the signed query unchanged", async () => {
    const calls = consentPage({
      "GET /api/me/oauth/consent": () => json({ name: "Claude", redirectHost: "claude.ai" }),
      "POST /api/auth/oauth2/consent": () =>
        json({ redirect: true, url: "https://claude.ai/cb?code=x" }),
    });
    expect(
      await screen.findByRole("heading", { name: /^Claude wants to use .+ as you$/ }),
    ).toBeTruthy();
    expect(screen.getByText("It will return to claude.ai.")).toBeTruthy();
    expect(callsTo(calls, "GET", "/api/me/oauth/consent")[0]?.search).toBe("?client_id=c1");

    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => expect(goTo).toHaveBeenCalledWith("https://claude.ai/cb?code=x"));
    expect(callsTo(calls, "POST", "/api/auth/oauth2/consent")[0]?.body).toEqual({
      accept: true,
      oauth_query: QUERY,
    });
  });

  it("cancels with accept false", async () => {
    const calls = consentPage({
      "GET /api/me/oauth/consent": () => json({ name: "Claude", redirectHost: "claude.ai" }),
      "POST /api/auth/oauth2/consent": () =>
        json({ redirect: true, url: "https://claude.ai/cb?error=access_denied" }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(callsTo(calls, "POST", "/api/auth/oauth2/consent")[0]?.body).toEqual({
      accept: false,
      oauth_query: QUERY,
    });
  });

  it("explains that a person in no workspace has nothing to connect (US1 scenario 3)", async () => {
    consentPage({
      "GET /api/me/oauth/consent": () => json({ code: "NO_WORKSPACE", message: NO_WORKSPACE }, 403),
    });
    expect(await screen.findByText(NO_WORKSPACE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("says the link doesn't work for an unknown client", async () => {
    consentPage({});
    expect(await screen.findByRole("heading", { name: "This link doesn't work" })).toBeTruthy();
  });

  it("shows the server's sentence when answering fails", async () => {
    consentPage({
      "GET /api/me/oauth/consent": () => json({ name: "Claude", redirectHost: "claude.ai" }),
      "POST /api/auth/oauth2/consent": () =>
        json({ code: "VALIDATION_FAILED", message: "Some details aren't valid." }, 422),
    });
    const allow = await screen.findByRole("button", { name: "Allow" });
    allow.focus();
    fireEvent.click(allow);
    expect(await screen.findByText("Some details aren't valid.")).toBeTruthy();
    expect(goTo).not.toHaveBeenCalled();
    // The pressed button kept focus while it waited, and is usable again.
    expect(document.activeElement).toBe(allow);
    expect(allow.getAttribute("aria-disabled")).toBeNull();
  });

  it("reads the browser's query, which the router would rewrite", async () => {
    mockFetch({
      "GET /api/setup/status": () => json({ state: "claimed" }),
      "GET /api/auth/get-session": () => json(SESSION),
      "GET /api/me/oauth/consent": () => json({ name: "Claude", redirectHost: "claude.ai" }),
    });
    const { router } = open(`/oauth/consent?${QUERY}`);
    await screen.findByRole("button", { name: "Allow" });
    expect(router.state.location.searchStr).not.toBe(`?${QUERY}`);
    expect(window.location.search).toBe(`?${QUERY}`);
  });

  it("shows a heading while it loads", async () => {
    consentPage({ "GET /api/me/oauth/consent": () => new Promise<Response>(() => {}) });
    expect(await screen.findByRole("heading", { name: "Connect an AI client" })).toBeTruthy();
  });

  it("sends signed-out people to sign in and back", async () => {
    mockFetch({
      "GET /api/setup/status": () => json({ state: "claimed" }),
      "GET /api/auth/get-session": () => json(null),
    });
    const { router } = open(`/oauth/consent?${QUERY}`);
    await waitFor(() => expect(router.state.location.pathname).toBe("/sign-in"));
    // The exact bytes survive the round trip through `next`.
    expect(router.state.location.search).toMatchObject({ next: `/oauth/consent?${QUERY}` });
  });
});

describe("sign-in for an AI client (research R11)", () => {
  function signIn() {
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ana@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  }

  it("recognises only the provider's signed query", () => {
    expect(signedOAuthQuery(`?${QUERY}`)).toBe(QUERY);
    expect(signedOAuthQuery("?next=%2Fx")).toBeNull();
    expect(signedOAuthQuery("")).toBeNull();
  });

  it("sends the signed query and follows the provider to the consent page", async () => {
    const calls = mockFetch({
      "POST /api/auth/sign-in/email": () =>
        json({ redirect: true, url: `/oauth/consent?${QUERY}` }),
    });
    renderRoutes(
      { "/sign-in": () => <SignInForm next={undefined} oauthQuery={QUERY} /> },
      "/sign-in",
    );
    await screen.findByLabelText("Email");
    signIn();
    await waitFor(() => expect(goTo).toHaveBeenCalledWith(`/oauth/consent?${QUERY}`));
    expect(callsTo(calls, "POST", "/api/auth/sign-in/email")[0]?.body).toMatchObject({
      oauth_query: QUERY,
    });
  });

  it("loads the consent page after sign-in without rewriting its query", async () => {
    mockFetch({
      "POST /api/auth/sign-in/email": () => json(SESSION),
      "GET /api/auth/get-session": () => json(SESSION),
    });
    renderRoutes({ "/sign-in": () => <SignInForm next={`/oauth/consent?${QUERY}`} /> }, "/sign-in");
    await screen.findByLabelText("Email");
    signIn();
    await waitFor(() => expect(goTo).toHaveBeenCalledWith(`/oauth/consent?${QUERY}`));
  });

  it("posts the exact signed query from the sign-in page, even when already signed in", async () => {
    const calls = mockFetch({
      "GET /api/setup/status": () => json({ state: "claimed" }),
      "GET /api/auth/get-session": () => json(SESSION),
      "GET /api/setup/providers": () => json([]),
      "POST /api/auth/sign-in/email": () =>
        json({ redirect: true, url: `/oauth/consent?${QUERY}` }),
    });
    const { router } = open(`/sign-in?${QUERY}`);
    await screen.findByLabelText("Email");
    expect(router.state.location.pathname).toBe("/sign-in");
    signIn();
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(callsTo(calls, "POST", "/api/auth/sign-in/email")[0]?.body).toMatchObject({
      oauth_query: QUERY,
    });
  });

  it("sends nothing extra for an ordinary sign-in", async () => {
    const calls = mockFetch({
      "POST /api/auth/sign-in/email": () => json(SESSION),
      "GET /api/auth/get-session": () => json(SESSION),
    });
    renderRoutes({ "/sign-in": () => <SignInForm next={undefined} /> }, "/sign-in", {
      stubs: ["/"],
    });
    await screen.findByLabelText("Email");
    signIn();
    expect(await screen.findByText("/ page")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/auth/sign-in/email")[0]?.body).not.toHaveProperty(
      "oauth_query",
    );
    expect(goTo).not.toHaveBeenCalled();
  });

  it("passes the signed query on with a provider sign-in", async () => {
    const calls = mockFetch({
      "POST /api/auth/sign-in/social": () => json({ url: "https://accounts.google.com/x" }),
    });
    await signInWithProvider("google", null, QUERY);
    expect(callsTo(calls, "POST", "/api/auth/sign-in/social")[0]?.body).toMatchObject({
      oauth_query: QUERY,
    });
    expect(goTo).toHaveBeenCalledWith("https://accounts.google.com/x");
  });
});

describe("Profile → Connected apps", () => {
  const CLAUDE = {
    clientId: "c1",
    name: "Claude",
    redirectHost: "claude.ai",
    connectedAt: Date.parse("2026-12-01T10:00:00Z"),
  };

  function profile(clients: Handlers[string], extra: Handlers = {}) {
    const calls = mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/me/accounts": () => json([]),
          "GET /api/me/notification-settings": () => json({}),
          "GET /api/me/digest": () =>
            json({ frequency: "off", timeZone: null, nextDigestAt: null, emailAvailable: false }),
          "GET /api/me/mcp-clients": clients,
          ...extra,
        },
      }),
    );
    renderApp("/settings/account");
    return calls;
  }

  async function section() {
    const heading = await screen.findByRole("heading", { name: "Connected apps" });
    return heading.closest("section") as HTMLElement;
  }

  it("lists each client with where it returns and when it was connected", async () => {
    profile(() => json({ clients: [CLAUDE, { ...CLAUDE, clientId: "c2", name: "Cursor" }] }));
    const s = await section();
    expect(await within(s).findByText("Claude")).toBeTruthy();
    expect(within(s).getAllByText(/claude\.ai · Connected December 1, 2026/)).toHaveLength(2);
    // Each Disconnect button names its client (WCAG 2.4.6).
    expect(within(s).getByRole("button", { name: "Disconnect Claude" })).toBeTruthy();
    expect(within(s).getByRole("button", { name: "Disconnect Cursor" })).toBeTruthy();
  });

  it("says when no client is connected", async () => {
    profile(() => json({ clients: [] }));
    const s = await section();
    expect(await within(s).findByText("No AI clients are connected.")).toBeTruthy();
  });

  it("disconnects after the confirmation and refreshes the list", async () => {
    let clients = [CLAUDE];
    const calls = profile(() => json({ clients }), {
      "DELETE /api/me/mcp-clients/c1": () => {
        clients = [];
        return new Response(null, { status: 204 });
      },
    });
    const s = await section();
    fireEvent.click(await within(s).findByRole("button", { name: "Disconnect Claude" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Claude will lose access at once.")).toBeTruthy();
    expect(callsTo(calls, "DELETE", "/api/me/mcp-clients/c1")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    const emptyText = await within(s).findByText("No AI clients are connected.");
    expect(callsTo(calls, "DELETE", "/api/me/mcp-clients/c1")).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(emptyText));
  });

  it("offers a retry when the list can't load", async () => {
    profile(() => json({ code: "INTERNAL_ERROR", message: "Something went wrong." }, 500));
    const s = await section();
    expect(await within(s).findByRole("button", { name: /try again/i })).toBeTruthy();
  });
});
