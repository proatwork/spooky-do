import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "../src/components/sign-in/SignInForm";
import { SignInNotice, type SignInSearch } from "../src/components/sign-in/SignInNotice";
import { parseSignInSearch } from "../src/routes/sign-in";
import { callsTo, json, mockFetch, newQueryClient, renderRoutes } from "./helpers";

const INCORRECT = "Email or password is incorrect.";
const LOCKED = "Too many attempts. Try again in 15 minutes.";
const SESSION = { user: { id: "u1", name: "Ana", email: "ana@example.com", image: null } };

function renderForm(next?: string) {
  return renderRoutes({ "/sign-in": () => <SignInForm next={next} /> }, "/sign-in", {
    stubs: ["/", "/settings/workspace/w1/members"],
  });
}

function signIn(email = "ana@example.com", password = "correct horse battery") {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sign-in notices", () => {
  const cases: [SignInSearch, string][] = [
    [
      { notice: "just-claimed" },
      "This deployment was just set up. Sign in with your account, or ask the admin for an invitation.",
    ],
    [{ error: "ACCOUNT_DEACTIVATED" }, "Your account is deactivated. Contact your administrator."],
    [
      { error: "DOMAIN_NOT_ALLOWED", domains: "@example.com" },
      "Only @example.com accounts can sign in here. Contact your administrator.",
    ],
    [
      { error: "DOMAIN_NOT_ALLOWED" },
      "Only company accounts can sign in here. Contact your administrator.",
    ],
    [
      { error: "EMAIL_NOT_VERIFIED_FOR_LINK", provider: "microsoft" },
      "We couldn't confirm this email with Microsoft. Sign in with your password, then connect Microsoft from your profile.",
    ],
    [
      { error: "EMAIL_NOT_VERIFIED_FOR_LINK", provider: "Google" },
      "We couldn't confirm this email with Google. Sign in with your password, then connect Google from your profile.",
    ],
    [
      { error: "NO_ACCESS" },
      "There's no account for this email yet. Ask a workspace admin for an invitation.",
    ],
  ];

  it.each(cases)("shows %o as the catalog sentence", async (search, sentence) => {
    renderRoutes({ "/": () => <SignInNotice search={search} /> }, "/");
    expect(await screen.findByText(sentence)).toBeTruthy();
  });

  it("shows nothing for unknown codes", async () => {
    renderRoutes(
      {
        "/": () => (
          <>
            <SignInNotice search={{ error: "BOGUS", notice: "other" }} />
            <p>rendered</p>
          </>
        ),
      },
      "/",
    );
    await screen.findByText("rendered");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps only known string search parameters", () => {
    expect(parseSignInSearch({ next: "/x", error: "NO_ACCESS", evil: "1", notice: 3 })).toEqual({
      next: "/x",
      error: "NO_ACCESS",
    });
  });
});

describe("sign-in form", () => {
  it("shows the server's generic sentence on wrong credentials", async () => {
    mockFetch({
      "POST /api/auth/sign-in/email": () =>
        json({ code: "INVALID_CREDENTIALS", message: INCORRECT }, 401),
    });
    renderForm();
    await screen.findByLabelText("Email");

    signIn();

    expect((await screen.findByRole("alert")).textContent).toBe(INCORRECT);
  });

  it("shows the lockout wait from the server", async () => {
    mockFetch({
      "POST /api/auth/sign-in/email": () =>
        json({ code: "RATE_LIMITED", message: LOCKED, details: { retryAfterSeconds: 900 } }, 429),
    });
    renderForm();
    await screen.findByLabelText("Email");

    signIn();

    expect(await screen.findByText(LOCKED)).toBeTruthy();
  });

  it("checks the fields before calling the server", async () => {
    const calls = mockFetch({});
    renderForm();
    await screen.findByLabelText("Email");

    signIn("not-an-email", "");

    expect(await screen.findByText("Enter a valid email address.")).toBeTruthy();
    expect(screen.getByText("Enter your password.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("refreshes the session, then goes to the safe next path", async () => {
    const calls = mockFetch({
      "POST /api/auth/sign-in/email": () => json(SESSION),
      "GET /api/auth/get-session": () => json({ ...SESSION, session: { id: "s1" } }),
    });
    const { router } = renderForm("/settings/workspace/w1/members");
    await screen.findByLabelText("Email");

    signIn("  Ana@Example.com ");

    expect(await screen.findByText("/settings/workspace/w1/members page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/settings/workspace/w1/members");
    expect(callsTo(calls, "POST", "/api/auth/sign-in/email")[0]?.body).toEqual({
      email: "ana@example.com",
      password: "correct horse battery",
    });
    const order = calls.map((c) => c.path);
    expect(order.indexOf("/api/auth/get-session")).toBeGreaterThan(
      order.indexOf("/api/auth/sign-in/email"),
    );
  });

  it("ignores an off-site next and lands on /", async () => {
    mockFetch({
      "POST /api/auth/sign-in/email": () => json(SESSION),
      "GET /api/auth/get-session": () => json({ ...SESSION, session: { id: "s1" } }),
    });
    const { router } = renderForm("//evil.example/steal");
    await screen.findByLabelText("Email");

    signIn();

    expect(await screen.findByText("/ page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });

  it("clears data cached for a previous person", async () => {
    mockFetch({
      "POST /api/auth/sign-in/email": () => json(SESSION),
      "GET /api/auth/get-session": () => json({ ...SESSION, session: { id: "s1" } }),
    });
    const queryClient = newQueryClient();
    queryClient.setQueryData(["me"], { stale: true });
    renderRoutes({ "/sign-in": () => <SignInForm next={undefined} /> }, "/sign-in", {
      stubs: ["/"],
      queryClient,
    });
    await screen.findByLabelText("Email");

    signIn();

    await screen.findByText("/ page");
    expect(queryClient.getQueryData(["me"])).toBeUndefined();
  });
});

describe("sign-in notice domains", () => {
  it("only shows a domain list that looks like one", async () => {
    const { renderHook } = await import("@testing-library/react");
    const { useSignInNotice } = await import("../src/components/sign-in/SignInNotice");
    const ok = renderHook(() =>
      useSignInNotice({ error: "DOMAIN_NOT_ALLOWED", domains: "@acme.com, @acme.io" }),
    );
    expect(ok.result.current).toBe(
      "Only @acme.com, @acme.io accounts can sign in here. Contact your administrator.",
    );
    const spoof = renderHook(() =>
      useSignInNotice({
        error: "DOMAIN_NOT_ALLOWED",
        domains: "verified staff. Call 555-0100 to restore access",
      }),
    );
    expect(spoof.result.current).not.toContain("555-0100");
  });
});
