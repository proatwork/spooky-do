/** Feature 003 User Story 3 in the web app (FR-016–FR-021). */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const parent = task({ number: 1, title: "Prepare laptop", progress: { done: 1, total: 3 } });
const child = task({
  number: 4,
  title: "Install VPN",
  parentId: "t1",
  depth: 3,
  ancestors: [
    { id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop" },
    { id: "t2", ref: "ONB-2", number: 2, title: "Install software" },
  ],
});

function detail(t: ReturnType<typeof task>, extra = {}) {
  return mockFetch(
    projectHandlers([t], {
      extra: {
        [`GET /api/workspaces/eng/tasks/${t.ref}`]: () => json({ task: t, projectArchived: false }),
        "GET /api/workspaces/eng/projects/ONB/tasks": (_: unknown, url: URL) =>
          json({
            items:
              url.searchParams.get("parent") === "ONB-1"
                ? [task({ number: 2, title: "Order hardware", parentId: "t1", depth: 2 })]
                : [],
            nextCursor: null,
          }),
        ...extra,
      },
    }),
  );
}

describe("subtasks in the task detail", () => {
  it("lists subtasks with progress and adds one", async () => {
    const calls = detail(parent, {
      "POST /api/workspaces/eng/projects/ONB/tasks": () => json({ task: task({ number: 9 }) }, 201),
    });
    renderApp("/workspace/eng/t/ONB-1");
    expect(await screen.findByRole("heading", { level: 2, name: "Subtasks" })).toBeTruthy();
    expect(screen.getAllByText("1 of 3 done").length).toBeGreaterThan(0);
    expect(await screen.findByRole("link", { name: "ONB-2 Order hardware" })).toBeTruthy();

    const input = screen.getByLabelText("New subtask of ONB-1");
    fireEvent.change(input, { target: { value: "Install software" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/projects/ONB/tasks")[0]?.body).toEqual({
        title: "Install software",
        parent: "ONB-1",
      }),
    );
  });

  it("shows the whole path as links in the breadcrumb", async () => {
    detail(child);
    renderApp("/workspace/eng/t/ONB-4");
    const path = await screen.findByRole("navigation", { name: "Task path" });
    expect(
      within(path)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Onboarding", "Prepare laptop", "Install software"]);
  });

  it("moves to another parent, and shows why a move is refused", async () => {
    const calls = detail(child, {
      "POST /api/workspaces/eng/tasks/ONB-4/reparent": () =>
        json(
          { code: "HIERARCHY_CYCLE", message: "A task can't go under one of its own subtasks." },
          422,
        ),
    });
    renderApp("/workspace/eng/t/ONB-4");
    fireEvent.click(await screen.findByRole("button", { name: "Move to parent…" }));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText("Parent task number") as HTMLInputElement;
    expect(field.value).toBe("ONB-2");
    fireEvent.change(field, { target: { value: "XYZ-3" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    expect(
      await within(dialog).findByText("Enter a task number from this project, like ONB-1."),
    ).toBeTruthy();

    fireEvent.change(field, { target: { value: "onb-9" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    expect(
      await within(dialog).findByText("A task can't go under one of its own subtasks."),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-4/reparent")[0]?.body).toEqual({
      parent: "ONB-9",
    });
  });

  it("asks before finishing a parent with open subtasks, and leaves them alone", async () => {
    const calls = detail(parent, {
      "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
        json({ task: { ...parent, columnId: "wfc_done", statusCategory: "done" } }),
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "wfc_done" } });
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Prepare laptop still has 2 open subtasks. Move it to Done anyway? The subtasks stay as they are.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/move")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Move anyway" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/move")).toHaveLength(1),
    );
  });
});

describe("the short path on cards", () => {
  it("shortens long paths and keeps the full one for hover and screen readers", async () => {
    const deep = task({
      number: 5,
      title: "Configure",
      depth: 4,
      ancestors: [
        { id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop" },
        { id: "t2", ref: "ONB-2", number: 2, title: "Install software" },
        { id: "t4", ref: "ONB-4", number: 4, title: "Install VPN" },
      ],
    });
    mockFetch(projectHandlers([deep]));
    renderApp("/workspace/eng/p/ONB/board");
    const fullText = "Prepare laptop › Install software › Install VPN";
    const full = await screen.findByText(fullText);
    expect(full.className).toContain("sr-only");
    expect(full.parentElement?.getAttribute("title")).toBe(fullText);
    expect(screen.getByText("Prepare laptop › … › Install VPN").getAttribute("aria-hidden")).toBe(
      "true",
    );
  });
});
