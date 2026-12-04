/** Feature 003 User Story 1: the board (FR-007, FR-011, FR-024, FR-028). */
import "../src/i18n";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyProjectMessage } from "../src/lib/project-live";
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

  it("widens its columns from 1920 px up (feature 017 FR-008)", async () => {
    mockFetch(projectHandlers([]));
    renderApp("/workspace/eng/p/ONB/board");
    const lane = (await column("To Do")).closest(".snap-start");
    expect(lane?.classList.contains("w-72")).toBe(true);
    expect(lane?.classList.contains("3xl:w-88")).toBe(true);
  });

  it("puts a + in each column's header in place of the inline add field (feature 005)", async () => {
    mockFetch(projectHandlers([]));
    renderApp("/workspace/eng/p/ONB/board");
    for (const column of ["To Do", "In Progress", "Done"]) {
      expect(await screen.findByRole("button", { name: `Add a task to ${column}` })).toBeTruthy();
    }
    expect(screen.queryByLabelText("New task in To Do")).toBeNull();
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

describe("reading the board at a glance (feature 005 User Story 3)", () => {
  it("heads each column with its status icon, name and task count", async () => {
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks": () =>
            json({ items: [task({ number: 1 }), task({ number: 2 })], nextCursor: "c", total: 57 }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const heading = await screen.findByRole("heading", { level: 2, name: /^To Do/ });
    await waitFor(() => expect(heading.textContent).toContain("57 tasks"));
    expect(heading.querySelector("svg")).toBeTruthy();
    // Without a total from the server (older pages), the loaded cards are counted.
    expect((await screen.findByRole("heading", { level: 2, name: /^Done/ })).textContent).toContain(
      "0 tasks",
    );
  });

  it("adjusts a column's count on this person's own create and move", async () => {
    const one = task({ number: 1 });
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks": () =>
            json({ items: [one], nextCursor: null, total: 1 }),
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_done/tasks": () =>
            json({ items: [], nextCursor: null, total: 0 }),
          "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
            json({ task: { ...one, columnId: "wfc_done", statusCategory: "done" } }),
          "POST /api/workspaces/eng/projects/ONB/tasks": () =>
            json({ task: task({ number: 2, title: "New" }) }, 201),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const todo = await screen.findByRole("heading", { level: 2, name: /^To Do/ });
    await waitFor(() => expect(todo.textContent).toContain("1 task"));

    fireEvent.click(screen.getByRole("button", { name: "Add a task to To Do" }));
    const dialog = await screen.findByRole("dialog", { name: "ONB › New task" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "New" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(todo.textContent).toContain("2 tasks"));

    fireEvent.click(
      within(
        screen
          .getAllByRole("listitem")
          .find((li) => li.textContent?.includes("ONB-1")) as HTMLElement,
      ).getByRole("button", { name: "Task actions" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const move = await screen.findByRole("dialog");
    fireEvent.change(within(move).getByLabelText("Column"), { target: { value: "wfc_done" } });
    fireEvent.click(within(move).getByRole("button", { name: "Move" }));
    const done = screen.getByRole("heading", { level: 2, name: /^Done/ });
    await waitFor(() => expect(done.textContent).toContain("1 task"));
    expect(todo.textContent).toContain("1 task");
  });

  it("lowers the count when this person archives a card", async () => {
    const one = task({ number: 1 });
    let archived = false;
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks": () =>
            json({
              items: archived ? [task({ number: 2 })] : [one, task({ number: 2 })],
              nextCursor: null,
              total: archived ? 1 : 2,
            }),
          "POST /api/workspaces/eng/tasks/ONB-1/archive": () => {
            archived = true;
            return json({ archivedCount: 1 });
          },
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const todo = await screen.findByRole("heading", { level: 2, name: /^To Do/ });
    await waitFor(() => expect(todo.textContent).toContain("2 tasks"));
    const card = (await screen.findByRole("link", { name: "ONB-1 Task 1" })).closest(
      "li",
    ) as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Task actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(todo.textContent).toContain("1 task"));
    expect(todo.textContent).not.toContain("2 tasks");
  });

  it("refetches the count when someone else's change arrives live", async () => {
    let total = 2;
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks": () =>
            json({ items: [task({ number: 1 })], nextCursor: null, total }),
        },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/p/ONB/board");
    const todo = await screen.findByRole("heading", { level: 2, name: /^To Do/ });
    await waitFor(() => expect(todo.textContent).toContain("2 tasks"));
    total = 5;
    act(() =>
      applyProjectMessage(queryClient, "eng", {
        type: "TASK_CREATED",
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
        ref: "ONB-9",
      }),
    );
    await waitFor(() => expect(todo.textContent).toContain("5 tasks"));
  });

  it("keeps the count when Show more pages in more cards", async () => {
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks": (_: unknown, url: URL) =>
            url.searchParams.get("cursor")
              ? json({ items: [task({ number: 3 })], nextCursor: null })
              : json({
                  items: [task({ number: 1 }), task({ number: 2 })],
                  nextCursor: "c2",
                  total: 3,
                }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const todo = await screen.findByRole("heading", { level: 2, name: /^To Do/ });
    await waitFor(() => expect(todo.textContent).toContain("3 tasks"));
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "ONB-3 Task 3" })).toBeTruthy();
    expect(todo.textContent).toContain("3 tasks");
  });

  it("names every chip and the assignees on a card", async () => {
    mockFetch(
      projectHandlers([
        task({
          number: 1,
          priority: "high",
          progress: { done: 1, total: 3 },
          commentCount: 2,
          dueDate: "2000-01-01",
        }),
        task({
          number: 2,
          assignees: [{ userId: "u2", name: "Bo Li", image: null, inWorkspace: true }],
        }),
      ]),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const first = (await screen.findByRole("link", { name: "ONB-1 Task 1" })).closest(
      "li",
    ) as HTMLElement;
    for (const name of ["High priority", "1 of 3 done", "2 comments", "Unassigned"]) {
      expect(within(first).getByRole("img", { name })).toBeTruthy();
    }
    expect(within(first).getByText("Overdue")).toBeTruthy();
    const second = screen.getByRole("link", { name: "ONB-2 Task 2" }).closest("li") as HTMLElement;
    expect(within(second).getByText("Bo Li")).toBeTruthy();
    expect(within(second).queryByRole("img", { name: /priority$/ })).toBeNull();
    expect(within(second).queryByRole("img", { name: "Unassigned" })).toBeNull();
  });

  it("shows a subtask's parent above its number, shortening long chains", async () => {
    const ancestors = [
      { id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop" },
      { id: "t2", ref: "ONB-2", number: 2, title: "Install software" },
      { id: "t4", ref: "ONB-4", number: 4, title: "Install VPN" },
    ];
    mockFetch(
      projectHandlers([
        task({ number: 2, title: "Install software", depth: 2, ancestors: ancestors.slice(0, 1) }),
        task({ number: 5, title: "Configure", depth: 4, ancestors }),
        task({ number: 6, title: "Top level" }),
      ]),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const one = (await screen.findByRole("link", { name: "ONB-2 Install software" })).closest(
      "li",
    ) as HTMLElement;
    expect(within(one).getByText("Prepare laptop").className).toContain(
      "group-hover:whitespace-normal",
    );

    const deep = screen.getByRole("link", { name: "ONB-5 Configure" }).closest("li") as HTMLElement;
    const short = within(deep).getByText("Prepare laptop › … › Install VPN");
    expect(short.getAttribute("aria-hidden")).toBe("true");
    expect(short.className).toContain("group-hover:hidden");
    expect(short.className).toContain("group-focus-within:hidden");
    const full = within(deep).getByText("Prepare laptop › Install software › Install VPN");
    expect(full.className).toContain("sr-only");
    expect(full.className).toContain("group-hover:not-sr-only");
    expect(full.className).toContain("group-focus-within:not-sr-only");

    const top = screen.getByRole("link", { name: "ONB-6 Top level" }).closest("li") as HTMLElement;
    expect(top.querySelector(".truncate")).toBeNull();
  });
});
