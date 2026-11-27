import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PasswordForm } from "../src/components/profile/PasswordForm";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const NEW = "a brand new password";
const WRONG = "Email or password is incorrect.";
const PASSWORD = "POST /api/me/password";

function renderForm(requireCurrent: boolean, handlers: Handlers = {}) {
  const calls = mockFetch(handlers);
  const onChanged = vi.fn();
  renderRoutes(
    { "/": () => <PasswordForm requireCurrent={requireCurrent} onChanged={onChanged} /> },
    "/",
  );
  return { calls, onChanged };
}

function fill(values: { current?: string; next?: string; repeat?: string }) {
  if (values.current !== undefined) {
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: values.current },
    });
  }
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: values.next ?? NEW },
  });
  fireEvent.change(screen.getByLabelText("Repeat the new password"), {
    target: { value: values.repeat ?? values.next ?? NEW },
  });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("password form", () => {
  it("sends the current and the new password", async () => {
    const { calls, onChanged } = renderForm(true, { [PASSWORD]: () => json(null, 204) });
    await screen.findByLabelText("Current password");

    fill({ current: "the old password" });

    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(callsTo(calls, "POST", "/api/me/password")[0]?.body).toEqual({
      currentPassword: "the old password",
      newPassword: NEW,
    });
  });

  it("asks for no current password when the change is forced", async () => {
    const { calls, onChanged } = renderForm(false, { [PASSWORD]: () => json(null, 204) });
    await screen.findByLabelText("New password");
    expect(screen.queryByLabelText("Current password")).toBeNull();

    fill({});

    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(callsTo(calls, "POST", "/api/me/password")[0]?.body).toEqual({ newPassword: NEW });
  });

  it("checks length, repetition and the current password before calling the server", async () => {
    const { calls } = renderForm(true);
    await screen.findByLabelText("Current password");

    fill({ current: "", next: "short", repeat: "other" });

    expect(await screen.findByText("Use at least 12 characters.")).toBeTruthy();
    expect(screen.getByText("Enter your current password.")).toBeTruthy();
    expect(calls).toHaveLength(0);

    fill({ current: "x", next: NEW, repeat: "something else entirely" });
    expect(await screen.findByText("The passwords don't match.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("shows a wrong current password next to that field", async () => {
    const { onChanged } = renderForm(true, {
      [PASSWORD]: () => json({ code: "INVALID_CREDENTIALS", message: WRONG }, 401),
    });
    await screen.findByLabelText("Current password");

    fill({ current: "not it" });

    expect(await screen.findByText(WRONG)).toBeTruthy();
    expect(screen.getByLabelText("Current password").getAttribute("aria-invalid")).toBe("true");
    expect(onChanged).not.toHaveBeenCalled();
  });
});
