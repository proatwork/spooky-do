/**
 * The account menu (feature 002 FR-005, feature 016 FR-018): the person's name and email,
 * "Account settings" and "Sign out". The theme moved to the sidebar's bottom row
 * (test/theme-switch.test.tsx). The sign-out test comes from 001's header.test.tsx.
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
    stubs: ["/sign-in", "/settings/account"],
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
  it("is the avatar, named by the initials it shows, then Account menu (WCAG 2.5.3)", async () => {
    renderMenu();
    const trigger = await screen.findByRole("button", { name: "AP Account menu" });
    expect(trigger.textContent).toBe("AP");
  });

  it("is named Account menu alone when it shows a photo", async () => {
    renderMenu(undefined, { image: "/api/avatars/u1" } as never);
    expect(await screen.findByRole("button", { name: "Account menu" })).toBeTruthy();
  });

  it("names the person and their email, then offers Account settings and Sign out only", async () => {
    renderMenu();
    const menu = await openMenu();
    expect(menu.textContent).toContain("Ana Pop");
    expect(menu.textContent).toContain("ana@example.com");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Account settings", "Sign out"]);
    expect(within(menu).queryByRole("group", { name: "Theme" })).toBeNull();
    expect(within(menu).queryByRole("menuitem", { name: "Administration" })).toBeNull();
  });

  it("opens the account page from Account settings", async () => {
    const { router } = renderMenu();
    const menu = await openMenu();

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Account settings" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/settings/account"));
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
