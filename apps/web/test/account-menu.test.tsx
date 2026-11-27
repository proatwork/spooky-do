/**
 * The account menu (feature 002 FR-005, clarifications 2026-11-27): Profile, the theme switch and
 * Sign out. The sign-out and profile tests come from 001's header.test.tsx; "Administration"
 * moved out of this menu into the sidebar's Admin link (test/shell.test.tsx).
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMenu } from "../src/components/shell/AccountMenu";
import { APPEARANCE_STORAGE_KEY, resetAppearanceForTests } from "../src/lib/appearance";
import { callsTo, json, mockFetch, newQueryClient, renderRoutes } from "./helpers";

const USER = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: true,
  mustChangePassword: false,
  appearance: { theme: "auto", accent: "blue" },
};

function renderMenu(
  patch: (body: unknown) => Response = (body) =>
    json({ user: { ...USER, appearance: { ...USER.appearance, ...(body as object) } } }),
  user: Partial<typeof USER> = {},
) {
  const calls = mockFetch({
    "GET /api/me": () => json({ user: { ...USER, ...user }, workspaces: [] }),
    "POST /api/auth/sign-out": () => json({ success: true }),
    "PATCH /api/me": patch,
  });
  const queryClient = newQueryClient();
  const { router } = renderRoutes({ "/": AccountMenu }, "/", {
    stubs: ["/sign-in", "/profile"],
    queryClient,
  });
  return { calls, router, queryClient };
}

async function openMenu() {
  const trigger = await screen.findByRole("button", { name: /Account menu$/ });
  fireEvent.click(trigger);
  return screen.findByRole("menu");
}

beforeEach(() => {
  localStorage.clear();
  resetAppearanceForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("account menu", () => {
  it("shows the person's name on the button, first in its accessible name", async () => {
    renderMenu();
    expect(await screen.findByRole("button", { name: "Ana Pop Account menu" })).toBeTruthy();
    expect((await screen.findByRole("button", { name: /Account menu$/ })).textContent).toContain(
      "Ana Pop",
    );
  });

  it("offers Profile, the theme switch and Sign out, and nothing about administration", async () => {
    renderMenu();
    const menu = await openMenu();
    expect(within(menu).getByRole("menuitem", { name: "Profile" })).toBeTruthy();
    expect(within(menu).getByRole("group", { name: "Theme" })).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: "Sign out" })).toBeTruthy();
    expect(within(menu).queryByRole("menuitem", { name: "Administration" })).toBeNull();
  });

  it("hides the theme switch while a new password is required (the server refuses saves)", async () => {
    renderMenu(undefined, { mustChangePassword: true });
    const menu = await openMenu();
    expect(within(menu).queryByRole("group", { name: "Theme" })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Sign out" })).toBeTruthy();
  });

  it("marks the current theme", async () => {
    renderMenu();
    const menu = await openMenu();
    const auto = within(menu).getByRole("menuitemradio", { name: "Auto (match this device)" });
    expect(auto.getAttribute("aria-checked")).toBe("true");
    expect(
      within(menu).getByRole("menuitemradio", { name: "Dark" }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("applies and saves a theme exactly as the profile does", async () => {
    const { calls } = renderMenu();
    const menu = await openMenu();

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Dark" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    await vi.waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/me").map((c) => c.body)).toEqual([{ theme: "dark" }]),
    );
    await vi.waitFor(() =>
      expect(
        within(menu).getByRole("menuitemradio", { name: "Dark" }).getAttribute("aria-checked"),
      ).toBe("true"),
    );
  });

  it("links to the profile", async () => {
    const { router } = renderMenu();
    const menu = await openMenu();

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Profile" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/profile"));
  });

  it("signs out, clears every cached query, keeps the appearance and goes to sign-in", async () => {
    const { calls, router, queryClient } = renderMenu();
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ theme: "dark", accent: "teal" }));
    queryClient.setQueryData(["session"], { user: USER });
    const menu = await openMenu();

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Sign out" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/sign-in"));
    expect(callsTo(calls, "POST", "/api/auth/sign-out")).toHaveLength(1);
    expect(queryClient.getQueryData(["session"])).toBeUndefined();
    expect(queryClient.getQueryData(["me"])).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? "null")).toEqual({
      theme: "dark",
      accent: "teal",
    });
  });
});
