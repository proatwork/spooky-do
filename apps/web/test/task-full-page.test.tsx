/**
 * Feature 005 research R14 and FR-005, FR-007a: the task's full page, laid out like Kaneo's, and
 * the project views' `?task=` address (research R4).
 */
import "../src/i18n";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch, pageWidthClasses, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const laptop = task({ number: 1, title: "Prepare laptop", description: "Order it" });

function serve(t = laptop) {
  mockFetch(
    projectHandlers([t], {
      extra: {
        [`GET /api/workspaces/eng/tasks/${t.ref}`]: () => json({ task: t, projectArchived: false }),
        "GET /api/workspaces/eng/projects/ONB/tasks": (_: unknown, url: URL) =>
          json({
            items: url.searchParams.get("parent") === "root" ? [t] : [],
            nextCursor: null,
          }),
      },
    }),
  );
}

/** The section names in the task body, in order (the drawer's title is an `h2` too). */
const sections = (root: HTMLElement) =>
  [...root.querySelectorAll("article h2, article h3, article section [id$='-label']")]
    .map((h) => h.textContent)
    .filter((name) => name !== laptop.title);

describe("the task's full page", () => {
  it("keeps old task links working, with the title as the h1", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    expect(await screen.findByRole("heading", { level: 1, name: "Prepare laptop" })).toBeTruthy();
  });

  it("keeps today's 72rem width, aligned to the sidebar (feature 017 FR-005a)", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    const title = await screen.findByRole("heading", { level: 1, name: "Prepare laptop" });
    expect(pageWidthClasses(title)).toEqual(["max-w-[72rem]"]);
  });

  it("shows the breadcrumb {project} / {KEY-n}, with the project linking to its board", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.textContent).toBe("Onboarding/ONB-1");
    expect(within(crumbs).getByRole("link", { name: "Onboarding" }).getAttribute("href")).toBe(
      "/workspace/eng/p/ONB/board",
    );
  });

  it("shows the task number once, in the breadcrumb", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    await screen.findByRole("heading", { level: 1, name: "Prepare laptop" });
    expect(screen.getAllByText("ONB-1")).toHaveLength(1);
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toContain("ONB-1");
  });

  it("puts Archive and Task actions in the header", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    const header = crumbs.parentElement as HTMLElement;
    expect(within(header).getByRole("button", { name: "Archive" })).toBeTruthy();
    expect(within(header).getByRole("button", { name: "Task actions" })).toBeTruthy();
  });

  it("places the Properties panel after the title and before the description in DOM order", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    const title = await screen.findByRole("heading", { level: 1, name: "Prepare laptop" });
    const panel = screen.getByRole("region", { name: "Properties" });
    const description = screen.getByText("Order it");
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(title, panel)).toBe(true);
    expect(follows(panel, description)).toBe(true);
  });

  it("renders the same task sections as the drawer", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    await screen.findByRole("heading", { level: 1, name: "Prepare laptop" });
    await screen.findByText("Order it");
    const page = sections(document.body);
    vi.unstubAllGlobals();
    document.body.innerHTML = "";

    serve();
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const drawer = await screen.findByRole("dialog", { name: "Prepare laptop" });
    await within(drawer).findByText("Order it");
    expect(sections(drawer)).toEqual(page.filter((name) => name !== "Properties"));
    expect(page).toEqual(["Properties", "Description", "Subtasks", "Files", "Activity"]);
  });

  it("puts Subtasks and Activity one level below the page's title", async () => {
    serve();
    renderApp("/workspace/eng/t/ONB-1");
    expect(await screen.findByRole("heading", { level: 2, name: "Subtasks" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Activity" })).toBeTruthy();
  });
});

describe("moving between full pages", () => {
  it("never carries an open editor to the next task", async () => {
    const other = task({ number: 2, title: "Order hardware" });
    mockFetch(
      projectHandlers([laptop, other], {
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-1": () =>
            json({ task: laptop, projectArchived: false }),
          "GET /api/workspaces/eng/tasks/ONB-2": () =>
            json({ task: other, projectArchived: false }),
          "GET /api/workspaces/eng/projects/ONB/tasks": () => json({ items: [], nextCursor: null }),
        },
      }),
    );
    const { router } = renderApp("/workspace/eng/t/ONB-2");
    await screen.findByRole("heading", { level: 1, name: "Order hardware" });
    const go = (ref: string) =>
      act(() => router.navigate({ to: "/workspace/$id/t/$ref", params: { id: "eng", ref } }));
    await go("ONB-1");
    fireEvent.click(await screen.findByRole("button", { name: "Edit Description" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
      target: { value: "Draft for ONB-1" },
    });
    // ONB-2 is cached, so its page shows at once: the editor must not still be open on it.
    await go("ONB-2");
    await screen.findByRole("heading", { level: 1, name: "Order hardware" });
    expect(screen.queryByRole("textbox", { name: "Description" })).toBeNull();
    expect(screen.queryByText("Draft for ONB-1")).toBeNull();
  });
});

describe("the ?task= address on the project views", () => {
  it.each(["board", "list", "activity"])("opens the drawer over the %s", async (view) => {
    serve();
    const { router } = renderApp(`/workspace/eng/p/ONB/${view}?task=onb-1`);
    expect(await screen.findByRole("dialog", { name: "Prepare laptop" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/workspace/eng/p/ONB/${view}`);
    expect(router.state.location.search).toEqual({ task: "ONB-1" });
  });
});
