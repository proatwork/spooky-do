/**
 * The theme switch in the sidebar's bottom row (feature 016 FR-006, research R7): it saves as the
 * account page does, shows a failed save, and hides while a new password is required.
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeSwitch, ThemeSwitchError } from "../src/components/shell/ThemeSwitch";
import { resetAppearanceForTests } from "../src/lib/appearance";
import { callsTo, json, mockFetch, newQueryClient, renderRoutes } from "./helpers";

const USER = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: false,
  mustChangePassword: false,
  appearance: { theme: "auto", accent: "blue" },
};

function Bottom() {
  return (
    <>
      <ThemeSwitchError />
      <ThemeSwitch />
    </>
  );
}

function renderSwitch(
  patch: (body: unknown) => Response = (body) =>
    json({ user: { ...USER, appearance: { ...USER.appearance, ...(body as object) } } }),
  user: Partial<typeof USER> = {},
) {
  const calls = mockFetch({
    "GET /api/me": () => json({ user: { ...USER, ...user }, workspaces: [] }),
    "PATCH /api/me": patch,
  });
  renderRoutes({ "/": Bottom }, "/", { queryClient: newQueryClient() });
  return { calls };
}

beforeEach(() => {
  localStorage.clear();
  resetAppearanceForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("theme switch", () => {
  it("marks the current theme", async () => {
    renderSwitch();
    const group = await screen.findByRole("radiogroup", { name: "Theme" });
    expect(
      within(group)
        .getByRole("radio", { name: "Auto (match this device)" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("applies and saves a theme exactly as the account page does", async () => {
    const { calls } = renderSwitch();
    const group = await screen.findByRole("radiogroup", { name: "Theme" });

    fireEvent.click(within(group).getByRole("radio", { name: "Dark" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    await vi.waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/me").map((c) => c.body)).toEqual([{ theme: "dark" }]),
    );
  });

  it("says when the save failed, and goes back", async () => {
    renderSwitch(() => json({ error: { code: "INTERNAL", message: "x" } }, 500));
    const group = await screen.findByRole("radiogroup", { name: "Theme" });

    fireEvent.click(within(group).getByRole("radio", { name: "Dark" }));

    expect(
      await screen.findByText(
        "We couldn't save your appearance, so it's back to how it was. Try again.",
      ),
    ).toBeTruthy();
    await vi.waitFor(() =>
      expect(
        within(group)
          .getByRole("radio", { name: "Auto (match this device)" })
          .getAttribute("aria-checked"),
      ).toBe("true"),
    );
  });

  it("hides while a new password is required (the server refuses saves)", async () => {
    const { calls } = renderSwitch(undefined, { mustChangePassword: true });
    // Let GET /me land before deciding it stays hidden.
    await vi.waitFor(() => expect(callsTo(calls, "GET", "/api/me")).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("radiogroup", { name: "Theme" })).toBeNull();
  });
});
