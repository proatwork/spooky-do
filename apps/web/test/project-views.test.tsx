/** Feature 003 FR-020, FR-022, US4: the list view, sorting and the remembered view. */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDEBAR_GROUPS_KEY } from "../src/components/shell/NavGroup";
import { VIEW_KEY } from "../src/lib/projects";
import { json, mockFetch, renderApp } from "./helpers";
import { PROJECT, projectHandlers, task } from "./support/projects";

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

describe("the sidebar's Projects group (feature 005 FR-017, feature 016 FR-003)", () => {
  const OTHER = { ...PROJECT, id: "p2", key: "HIR", name: "Hiring" };
  function serve(role = "member") {
    return mockFetch(
      projectHandlers([], {
        role,
        extra: {
          "GET /api/workspaces/eng/projects": () =>
            json([
              { ...PROJECT, openTaskCount: 0 },
              { ...OTHER, openTaskCount: 0 },
            ]),
          "GET /api/workspaces/eng/tasks/ONB-1": () =>
            json({ task: task({ number: 1, title: "Prepare laptop" }), projectArchived: false }),
          "GET /api/workspaces/eng/projects/ONB/tasks": () => json({ items: [], nextCursor: null }),
        },
      }),
    );
  }
  const nav = () => screen.findByRole("navigation", { name: "Main" });

  it("shows Home and My tasks above Projects, with the live projects by name and the current one marked", async () => {
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    const main = await nav();
    expect(within(main).queryByRole("button", { name: "Collapse Overview" })).toBeNull();
    expect(await within(main).findByRole("link", { name: "Home" })).toBeTruthy();
    expect(within(main).getByRole("link", { name: "My tasks" })).toBeTruthy();
    const projects = await within(main).findByRole("list", { name: "Projects" });
    await within(projects).findByRole("link", { name: "Hiring" });
    const links = within(projects).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Onboarding", "Hiring"]);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(links[1]?.getAttribute("aria-current")).toBeNull();
    expect(within(main).getByRole("button", { name: "Add project" })).toBeTruthy();
  });

  it("marks the project as current on its tasks' full pages too", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    const projects = await within(await nav()).findByRole("list", { name: "Projects" });
    expect(
      (await within(projects).findByRole("link", { name: "Onboarding" })).getAttribute(
        "aria-current",
      ),
    ).toBe("page");
  });

  it("offers Add project to Members and Admins only", async () => {
    serve("viewer");
    renderApp("/workspace/eng/p/ONB/board");
    const main = await nav();
    await within(main).findByRole("list", { name: "Projects" });
    expect(within(main).queryByRole("button", { name: "Add project" })).toBeNull();
  });

  it("opens the create-project dialog from Add project", async () => {
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await within(await nav()).findByRole("button", { name: "Add project" }));
    expect(await screen.findByRole("dialog", { name: "Create a project" })).toBeTruthy();
  });

  it("collapses and expands each group, remembered in this browser", async () => {
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    const main = await nav();
    fireEvent.click(await within(main).findByRole("button", { name: "Collapse Projects" }));
    const expand = within(main).getByRole("button", { name: "Expand Projects" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(within(main).queryByRole("list", { name: "Projects" })).toBeNull();
    expect(JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) ?? "{}")).toEqual({
      projects: true,
      account: false,
      workspace: false,
      deployment: false,
    });
    fireEvent.click(expand);
    expect(within(main).getByRole("list", { name: "Projects" })).toBeTruthy();
  });

  it("starts with the group as it was left, also from before feature 016", async () => {
    localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify({ overview: true, projects: true }));
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    const main = await nav();
    expect(await within(main).findByRole("button", { name: "Expand Projects" })).toBeTruthy();
    expect(within(main).getByRole("link", { name: "Home" })).toBeTruthy();
  });

  it("lets the project list scroll on its own, under Home and My tasks", async () => {
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    const projects = await within(await nav()).findByRole("list", { name: "Projects" });
    expect(projects.parentElement?.className).toContain("overflow-y-auto");
  });
});

describe("the project header (feature 005 FR-018)", () => {
  it("shows the workspace and project as a breadcrumb, the name as the h1", async () => {
    list();
    renderApp("/workspace/eng/p/ONB/list");
    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.textContent).toBe("Engineering/Onboarding");
    expect(within(crumbs).getByRole("link", { name: "Engineering" }).getAttribute("href")).toBe(
      "/workspace/eng",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Onboarding" })).toBeTruthy();
  });

  it("has tabs for every view, the current one marked", async () => {
    list();
    renderApp("/workspace/eng/p/ONB/list");
    const views = await screen.findByRole("navigation", { name: "Views" });
    const tabs = within(views).getAllByRole("link");
    expect(tabs.map((l) => l.textContent)).toEqual([
      "Board",
      "List",
      "Activity",
      "Archive",
      "Settings",
    ]);
    expect(tabs.map((l) => l.getAttribute("aria-current"))).toEqual([
      null,
      "page",
      null,
      null,
      null,
    ]);
    expect(tabs.every((l) => l.querySelector("svg"))).toBe(true);
  });
});
