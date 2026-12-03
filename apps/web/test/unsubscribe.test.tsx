/**
 * The unsubscribe page (feature 007 User Story 4, contracts/ui-contract.md): no sign-in, one
 * button, nothing changes until it's pressed, and the invalid-link message.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublicPath } from "../src/lib/guards";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";

const TOKEN = "abc.sig";

function page(handlers: Handlers) {
  const calls = mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () => json(null),
    ...handlers,
  });
  const { router } = renderApp(`/unsubscribe/${TOKEN}`);
  return { calls, router };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("/unsubscribe/$token", () => {
  it("is open without signing in", () => {
    expect(isPublicPath(`/unsubscribe/${TOKEN}`)).toBe(true);
  });

  it("asks first, names the deployment, and changes nothing until the button (FR-025)", async () => {
    const { calls, router } = page({
      [`GET /api/unsubscribe/${TOKEN}`]: () => json({ valid: true, appName: "Acme PM" }),
      [`POST /api/unsubscribe/${TOKEN}`]: () => new Response(null, { status: 204 }),
    });
    expect(
      await screen.findByRole("heading", { name: "Stop digest emails from Acme PM?" }),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/unsubscribe/${TOKEN}`);
    expect(callsTo(calls, "POST", `/api/unsubscribe/${TOKEN}`)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Unsubscribe from digests" }));
    expect(
      await screen.findByText(
        "You won't get digest emails any more. You can turn them back on in your profile.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", `/api/unsubscribe/${TOKEN}`)).toHaveLength(1);
    // The button is gone, so focus moves to the answer.
    await waitFor(() => expect(document.activeElement?.textContent).toBe("You're unsubscribed"));
    expect(screen.getByRole("link", { name: "Go to your profile" }).getAttribute("href")).toBe(
      "/settings/account",
    );
  });

  it("says a tampered link isn't valid and how to change the setting (US4 scenario 4)", async () => {
    page({ [`GET /api/unsubscribe/${TOKEN}`]: () => json({ valid: false, appName: "Acme PM" }) });
    expect(
      await screen.findByText(
        "This unsubscribe link isn't valid. Sign in and change your digest in your profile.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Unsubscribe from digests" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("offers a retry, not an invalid-link message, when the check can't reach the server", async () => {
    let fail = true;
    page({
      [`GET /api/unsubscribe/${TOKEN}`]: () =>
        fail
          ? json({ code: "INTERNAL_ERROR", message: "x" }, 500)
          : json({ valid: true, appName: "Acme PM" }),
    });
    expect(
      await screen.findByText("We couldn't check this link. Check your connection and try again."),
    ).toBeTruthy();
    expect(screen.queryByText(/This unsubscribe link isn't valid/)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(
      await screen.findByRole("heading", { name: "Stop digest emails from Acme PM?" }),
    ).toBeTruthy();
  });

  it("says so when the server refuses the link at the button", async () => {
    page({
      [`GET /api/unsubscribe/${TOKEN}`]: () => json({ valid: true, appName: "Acme PM" }),
      [`POST /api/unsubscribe/${TOKEN}`]: () =>
        json({ code: "NOT_FOUND", message: "We couldn't find that." }, 404),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Unsubscribe from digests" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "This link doesn't work" })).toBeTruthy(),
    );
  });
});
