/** Feature 006 User Stories 5 and 6: the My tasks page and notification settings. */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, pageWidthClasses, renderApp } from "./helpers";
import { projectHandlers } from "./support/projects";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const myTask = (ref: string, overrides: Record<string, unknown> = {}) => ({
  id: `id-${ref}`,
  ref,
  number: Number(ref.split("-")[1]),
  title: `Task ${ref}`,
  columnId: "wfc_todo",
  priority: "none",
  dueDate: null,
  ancestors: [],
  project: { key: ref.split("-")[0], name: ref.startsWith("ONB") ? "Onboarding" : "Hiring" },
  column: { name: "To Do", category: "todo" },
  ...overrides,
});

describe("my tasks page", () => {
  it("lists tasks by project, marks overdue ones and links to the board drawer", async () => {
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/workspaces/eng/my-tasks": () =>
            json({
              items: [
                myTask("ONB-1", { dueDate: "2020-01-01", priority: "high" }),
                myTask("HIR-4", {
                  ancestors: [{ id: "p", ref: "HIR-1", number: 1, title: "Hiring plan" }],
                }),
              ],
            }),
        },
      }),
    );
    renderApp("/workspace/eng/my-tasks");
    const heading = await screen.findByRole("heading", { level: 1, name: "My tasks" });
    expect(pageWidthClasses(heading)).toEqual([]); // feature 017 FR-004
    const sections = await screen.findAllByRole("heading", { level: 2 });
    expect(sections.map((h) => h.textContent)).toEqual(["Hiring1", "Onboarding1"]);
    const onb = screen.getByRole("link", { name: /ONB-1/ });
    expect(onb.getAttribute("href")).toBe("/workspace/eng/p/ONB/board?task=ONB-1");
    expect(within(onb).getByText(/^Overdue, due /)).toBeTruthy();
    expect(
      within(screen.getByRole("link", { name: /HIR-4/ })).getByText("Hiring plan"),
    ).toBeTruthy();
  });

  it("says so when nothing is assigned", async () => {
    mockFetch(
      projectHandlers([], {
        extra: { "GET /api/workspaces/eng/my-tasks": () => json({ items: [] }) },
      }),
    );
    renderApp("/workspace/eng/my-tasks");
    expect(await screen.findByText(/Nothing open is assigned to you/)).toBeTruthy();
  });
});

describe("notification settings", () => {
  it("shows mentions and assignments as always on and saves a switch on toggle", async () => {
    const settings = {
      comment: true,
      status: true,
      priority: true,
      due_date: true,
      archived: true,
    };
    const calls = mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/me/notification-settings": () => json(settings),
          "PUT /api/me/notification-settings": (body) => json({ ...settings, ...(body as object) }),
          "GET /api/me/accounts": () => json([]),
        },
      }),
    );
    renderApp("/settings/account");
    const status = await screen.findByRole("switch", { name: "Status changes" });
    expect(screen.getAllByText("Always on")).toHaveLength(2);
    fireEvent.click(status);
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/me/notification-settings")[0]?.body).toEqual({
        status: false,
      }),
    );
    await waitFor(() => expect((status as HTMLInputElement).checked).toBe(false));
  });
});
