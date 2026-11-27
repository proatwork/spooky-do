/** Password reset pages (spec User Story 7, FR-022): request, emailed-link landing, new password. */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routeTree } from "../src/routeTree.gen";
import { callsTo, type Handlers, json, mockFetch, newQueryClient } from "./helpers";

const NO_EMAIL =
  "Password reset by email isn't available here. Ask your administrator to reset it.";
const SENT = (email: string) =>
  `If ${email} has an account, a reset link is on its way. The link expires in 1 hour.`;
const NEW_PASSWORD = "a brand new password";

function renderAt(path: string, handlers: Handlers = {}) {
  const calls = mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () => json(null),
    ...handlers,
  });
  const queryClient = newQueryClient();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { calls, router };
}

async function requestReset(email: string) {
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requesting a reset", () => {
  it("says to ask an administrator when email isn't configured", async () => {
    const { calls } = renderAt("/reset-password", {
      "POST /api/auth/request-password-reset": () =>
        json({ code: "EMAIL_NOT_CONFIGURED", message: NO_EMAIL }, 409),
    });

    await requestReset("ana@example.com");

    expect(await screen.findByText(NO_EMAIL)).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/auth/request-password-reset")[0]?.body).toEqual({
      email: "ana@example.com",
      redirectTo: "/reset-password",
    });
  });

  it("shows the same confirmation whether or not the account exists", async () => {
    renderAt("/reset-password", {
      "POST /api/auth/request-password-reset": () => json({ status: true }),
    });

    await requestReset("nobody@example.com");

    expect(await screen.findByText(SENT("nobody@example.com"))).toBeTruthy();
  });

  it("explains an expired or used link", async () => {
    renderAt("/reset-password?error=INVALID_TOKEN");
    expect(
      await screen.findByText(
        "This reset link has expired or was already used. Request a new one.",
      ),
    ).toBeTruthy();
  });
});

describe("setting a new password", () => {
  it("moves the emailed ?token= to the new-password page", async () => {
    const { router } = renderAt("/reset-password?token=tok123");
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/reset-password/tok123");
  });

  it("posts the token and new password, then signs in with a notice", async () => {
    const { calls, router } = renderAt("/reset-password/tok123", {
      "POST /api/auth/reset-password": () => json({ status: true }),
    });
    fireEvent.change(await screen.findByLabelText("New password"), {
      target: { value: NEW_PASSWORD },
    });
    fireEvent.change(screen.getByLabelText("Repeat the new password"), {
      target: { value: NEW_PASSWORD },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));

    expect(
      await screen.findByText("Your password was changed. Sign in with the new one."),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe("/sign-in");
    expect(callsTo(calls, "POST", "/api/auth/reset-password")[0]?.body).toEqual({
      token: "tok123",
      newPassword: NEW_PASSWORD,
    });
  });

  it("shows the server's sentence when the token is no longer valid", async () => {
    renderAt("/reset-password/old", {
      "POST /api/auth/reset-password": () =>
        json({ code: "INVALID_TOKEN", message: "Invalid token" }, 400),
    });
    fireEvent.change(await screen.findByLabelText("New password"), {
      target: { value: NEW_PASSWORD },
    });
    fireEvent.change(screen.getByLabelText("Repeat the new password"), {
      target: { value: NEW_PASSWORD },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Invalid token");
  });
});
