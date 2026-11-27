/** Feature 003 User Story 1: the board (FR-007, FR-011, FR-024, FR-028). */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
});

const column = async (name: string) =>
  screen.findByRole("list", { name }).catch(() => {
    throw new Error(`No column "${name}"`);
  });

describe("board", () => {
  it("shows the project's columns with their cards, the project name as the h1", async () => {
    mockFetch(
      projectHandlers([
        task({ number: 1 }),
        task({ number: 2, columnId: "wfc_done", statusCategory: "done" }),
      ]),
    );
    renderApp("/workspace/eng/p/ONB/board");
    expect(await screen.findByRole("heading", { level: 1, name: "Onboarding" })).toBeTruthy();
    const todo = await column("To Do");
    expect(await within(todo).findByRole("link", { name: "ONB-1 Task 1" })).toBeTruthy();
    expect(within(await column("Done")).getByRole("link", { name: "ONB-2 Task 2" })).toBeTruthy();
    expect(within(await column("In Progress")).queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getAllByText("No tasks here.")).toHaveLength(1);
  });

  it("adds a task by title and keeps the field ready for the next", async () => {
    const calls = mockFetch(
      projectHandlers([], {
        extra: {
          "POST /api/workspaces/eng/projects/ONB/tasks": (body) =>
            json({ task: task({ number: 7, title: (body as { title: string }).title }) }, 201),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const input = await screen.findByLabelText("New task in To Do");
    fireEvent.change(input, { target: { value: "Prepare laptop" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);

    expect(await screen.findByRole("link", { name: "ONB-7 Prepare laptop" })).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe("");
    expect(callsTo(calls, "POST", "/api/workspaces/eng/projects/ONB/tasks")[0]?.body).toEqual({
      title: "Prepare laptop",
      columnId: "wfc_todo",
    });
  });

  it("moves a card with Move to…, at once, and keeps it there when the server agrees", async () => {
    const calls = mockFetch(
      projectHandlers([task({ number: 1 })], {
        extra: {
          "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
            json({
              task: task({ number: 1, columnId: "wfc_done", statusCategory: "done", rank: "b0" }),
            }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("button", { name: /Task actions$/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Column"), { target: { value: "wfc_done" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));

    expect(
      await within(await column("Done")).findByRole("link", { name: "ONB-1 Task 1" }),
    ).toBeTruthy();
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/move")[0]?.body).toEqual({
        columnId: "wfc_done",
        before: null,
        after: null,
      }),
    );
  });

  it("moves a card to the true end of a column whose later pages aren't loaded", async () => {
    const done = task({ number: 2, columnId: "wfc_done", statusCategory: "done", rank: "a5" });
    const calls = mockFetch(
      projectHandlers([task({ number: 1 }), done], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_done/tasks": () =>
            json({ items: [done], nextCursor: "more" }),
          "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
            json({
              task: task({ number: 1, columnId: "wfc_done", statusCategory: "done", rank: "z0" }),
            }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    await within(await column("Done")).findByRole("link", { name: "ONB-2 Task 2" });
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /Task actions$/ }))[0] as HTMLElement,
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Column"), { target: { value: "wfc_done" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    // Not "after ONB-2": ONB-2 is only the last loaded card, and the server knows the real end.
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/move")[0]?.body).toEqual({
        columnId: "wfc_done",
        before: null,
        after: null,
      }),
    );
  });

  it("puts a card back and says so when the move fails", async () => {
    mockFetch(
      projectHandlers([task({ number: 1 })], {
        extra: {
          "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
            json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("button", { name: /Task actions$/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Column"), { target: { value: "wfc_done" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));

    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(within(await column("To Do")).getByRole("link", { name: "ONB-1 Task 1" })).toBeTruthy();
  });

  it("gives each card a keyboard drag handle named after the task", async () => {
    mockFetch(projectHandlers([task({ number: 3 })]));
    renderApp("/workspace/eng/p/ONB/board");
    const handle = await screen.findByRole("button", { name: "Move ONB-3" });
    expect(handle.getAttribute("aria-roledescription")).toBe("sortable");
    expect(handle.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("shows Viewers everything and nothing that changes it", async () => {
    mockFetch(projectHandlers([task({ number: 1 })], { role: "viewer" }));
    renderApp("/workspace/eng/p/ONB/board");
    expect(await screen.findByRole("link", { name: "ONB-1 Task 1" })).toBeTruthy();
    expect(
      screen.getByText("You're a Viewer here, so you can see tasks but not change them."),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/New task in/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Task actions$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Move ONB/ })).toBeNull();
  });

  it("answers not-found for an unknown project", async () => {
    mockFetch(projectHandlers([]));
    renderApp("/workspace/eng/p/NOPE/board");
    expect(
      await screen.findByText(
        "We couldn't find that. It may not exist, or you may not have access to it.",
      ),
    ).toBeTruthy();
  });
});
