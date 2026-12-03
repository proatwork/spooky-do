/** The profile's Appearance section (feature 002 FR-016–FR-018, FR-022; spec US2 scenario 8). */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAppearanceForTests } from "../src/lib/appearance";
import { type Call, callsTo, json, mockFetch, renderApp } from "./helpers";

const ACCENT_NAMES = ["Blue", "Indigo", "Violet", "Rose", "Orange", "Green", "Teal", "Graphite"];
const USER = {
  id: "u1",
  name: "Bo Li",
  email: "bo@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: false,
  mustChangePassword: false,
  appearance: { theme: "auto", accent: "blue" },
};

let calls: Call[] = [];

function profile(patch: (body: unknown) => Response | Promise<Response>) {
  calls = mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () => json({ user: USER, session: { id: "s1" } }),
    "GET /api/me": () => json({ user: USER, workspaces: [] }),
    "GET /api/me/accounts": () => json([{ provider: "credential" }]),
    "GET /api/setup/providers": () => json([]),
    "PATCH /api/me": patch,
  });
  return renderApp("/settings/account");
}

const saved = (body: unknown) =>
  json({ user: { ...USER, appearance: { ...USER.appearance, ...(body as object) } } });

async function section() {
  return (await screen.findByRole("heading", { level: 2, name: "Appearance" })).closest(
    "section",
  ) as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  resetAppearanceForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Appearance section", () => {
  it("is the first section on the profile, with its explanation", async () => {
    profile(saved);
    const first = await section();
    const sections = [...document.querySelectorAll("main section")];
    expect(sections[0]).toBe(first);
    expect(
      within(first).getByText("How PPM looks for you, on every device you sign in to."),
    ).toBeTruthy();
  });

  it("offers Light, Dark and Auto (match this device), with Auto chosen by default", async () => {
    profile(saved);
    const theme = within(await section()).getByRole("radiogroup", { name: "Theme" });
    const radios = within(theme).getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["Light", "Dark", "Auto (match this device)"]);
    expect(
      within(theme)
        .getByRole("radio", { name: "Auto (match this device)" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("offers the 8 accents by name, Blue checked, the choice marked by more than colour", async () => {
    profile(saved);
    const accents = within(await section()).getByRole("radiogroup", { name: "Accent" });
    const radios = within(accents).getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(ACCENT_NAMES);
    const blue = within(accents).getByRole("radio", { name: "Blue" });
    expect(blue.getAttribute("aria-checked")).toBe("true");
    // The check mark appears only on the selected card.
    expect(blue.querySelector("svg")).not.toBeNull();
    expect(within(accents).getByRole("radio", { name: "Teal" }).querySelector("svg")).toBeNull();
  });

  it("moves between accents with the arrow keys, as a single group", async () => {
    profile(saved);
    const accents = within(await section()).getByRole("radiogroup", { name: "Accent" });
    const tabbable = within(accents)
      .getAllByRole("radio")
      .filter((r) => r.tabIndex === 0);
    expect(tabbable).toHaveLength(1);
    const blue = within(accents).getByRole("radio", { name: "Blue" });
    blue.focus();

    fireEvent.keyDown(blue, { key: "ArrowRight" });

    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(accents).getByRole("radio", { name: "Indigo" })),
    );
  });

  it("has no Save button and applies a choice at once, sending the right PATCH bodies", async () => {
    profile(saved);
    const first = await section();
    expect(within(first).queryByRole("button", { name: "Save" })).toBeNull();

    fireEvent.click(within(first).getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.click(within(first).getByRole("radio", { name: "Teal" }));
    expect(document.documentElement.dataset.accent).toBe("teal");

    await vi.waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/me").map((c) => c.body)).toEqual([
        { theme: "dark" },
        { accent: "teal" },
      ]),
    );
  });

  it("goes back and says so when saving fails (FR-018)", async () => {
    profile(() => json({ code: "INTERNAL_ERROR", message: "x" }, 500));
    const first = await section();

    fireEvent.click(within(first).getByRole("radio", { name: "Rose" }));

    expect(
      await within(first).findByText(
        "We couldn't save your appearance, so it's back to how it was. Try again.",
      ),
    ).toBeTruthy();
    expect(document.documentElement.dataset.accent).toBe("blue");
    expect(within(first).getByRole("radio", { name: "Blue" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });
});
