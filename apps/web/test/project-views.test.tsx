/** Feature 003 FR-020, FR-022, US4: the list view, sorting and the remembered view. */
import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VIEW_KEY } from "../src/lib/projects";
import { json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function list(calls: { query: string[] } = { query: [] }) {
  return mockFetch(
    projectHandlers([], {
      extra: {
        "GET /api/workspaces/eng/projects/ONB/tasks": (_: unknown, url: URL) => {
          calls.query.push(url.search);
          const parent = url.searchParams.get("parent");
          return json({
            items:
              parent === "root"
                ? [task({ number: 1, title: "Top", progress: { done: 0, total: 1 } })]
                : [task({ number: 2, title: "Child", parentId: "t1", depth: 2 })],
            nextCursor: null,
          });
        },
      },
    }),
  );
}

describe("list view", () => {
  it("shows a tree whose parents expand and collapse, remembered in this browser", async () => {
    list();
    renderApp("/workspace/eng/p/ONB/list");
    expect(await screen.findByRole("link", { name: "ONB-1 Top" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ONB-2 Child" })).toBeNull();
    const expand = screen.getByRole("button", { name: "Expand ONB-1" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    expect(await screen.findByRole("link", { name: "ONB-2 Child" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Collapse ONB-1" }).getAttribute("aria-expanded"),
    ).toBe("true");
    expect(JSON.parse(localStorage.getItem("ppm.project.p1.expanded") ?? "[]")).toEqual(["t1"]);
  });

  it("sorts by the chosen field among siblings", async () => {
    const seen = { query: [] as string[] };
    list(seen);
    renderApp("/workspace/eng/p/ONB/list");
    await screen.findByRole("link", { name: "ONB-1 Top" });
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "dueDate" } });
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "desc" } });
    await vi.waitFor(() =>
      expect(seen.query.some((q) => q.includes("sort=dueDate") && q.includes("order=desc"))).toBe(
        true,
      ),
    );
  });

  it("opens a project in the view last used here", async () => {
    list();
    localStorage.setItem(VIEW_KEY("eng", "ONB"), "list");
    const { router } = renderApp("/workspace/eng/p/ONB");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/workspace/eng/p/ONB/list"),
    );
  });

  it("marks the open project as current in the sidebar", async () => {
    list();
    renderApp("/workspace/eng/p/ONB/list");
    const link = await screen.findByRole("link", { name: "Onboarding" });
    expect(link.getAttribute("aria-current")).toBe("page");
  });
});
