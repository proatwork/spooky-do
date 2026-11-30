/**
 * Feature 009 User Story 4 on the board (contracts/ui-contract.md "Board (005)"): a column being
 * removed shows before its target, takes no drops, lets cards out, and `WORKFLOW_CHANGED` refetches.
 */
import "../src/i18n";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyProjectMessage } from "../src/lib/project-live";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { COLUMNS, PROJECT, projectHandlers, task } from "./support/projects";
import { stubLayout } from "./support/workflows";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BASE = "/api/workspaces/eng/projects/ONB";
const REVIEW = {
  id: "wfc_review",
  name: "Review",
  category: "in_progress",
  color: "neutral",
  icon: "eye",
  movingTo: "wfc_done",
};

function board(tasks: ReturnType<typeof task>[], extra = {}) {
  return projectHandlers(tasks, {
    extra: {
      [`GET ${BASE}`]: () => json({ project: PROJECT, columns: COLUMNS, movingColumns: [REVIEW] }),
      [`GET ${BASE}/columns/wfc_review/tasks`]: () =>
        json({ items: tasks.filter((x) => x.columnId === "wfc_review"), nextCursor: null }),
      ...extra,
    },
  });
}

/** Columns side by side, 240 px apart (all inside jsdom's 1024 px window), cards stacked. */
const COLUMN_GAP = 240;
const COLUMN_WIDTH = 220;

function layOutBoard() {
  const rectOf = (el: HTMLElement): [number, number, number, number] | null => {
    const lists = [...document.querySelectorAll<HTMLElement>('ul[aria-labelledby^="column-"]')];
    const list = el.tagName === "LI" ? el.parentElement : el.querySelector(":scope > ul");
    const column = lists.indexOf(list as HTMLElement);
    if (column >= 0 && el.tagName !== "LI") return [column * COLUMN_GAP, 0, COLUMN_WIDTH, 700];
    if (column >= 0) {
      const index = [...(list as HTMLElement).children].indexOf(el);
      return [column * COLUMN_GAP, 100 + index * 60, COLUMN_WIDTH, 50];
    }
    // The drag overlay starts where the card it shows is.
    const href = el.querySelector("a")?.getAttribute("href");
    const card = href
      ? lists.flatMap((l) => [...l.children]).find((li) => li.querySelector(`a[href="${href}"]`))
      : undefined;
    return card && card !== el ? rectOf(card as HTMLElement) : null;
  };
  stubLayout(rectOf);
}

const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

/** Lifts a card by its handle, presses `arrows`, and drops it, as the keyboard does. */
async function keyboardDrag(handle: HTMLElement, arrows: string[]) {
  handle.focus();
  fireEvent.keyDown(handle, { code: "Space", key: " " });
  await tick();
  for (const code of arrows) {
    fireEvent.keyDown(handle, { code, key: code });
    await tick();
  }
  fireEvent.keyDown(handle, { code: "Space", key: " " });
  await tick();
}

const columnNames = () =>
  screen.getAllByRole("heading", { level: 2 }).map((h) => h.querySelector("[id]")?.textContent);

describe("a column being removed on the board", () => {
  it("shows just before its target, muted, with where its tasks go and no add button", async () => {
    mockFetch(board([task({ number: 1, columnId: "wfc_review", statusCategory: "in_progress" })]));
    renderApp("/workspace/eng/p/ONB/board");
    const review = await screen.findByRole("list", { name: "Review" });
    expect(await within(review).findByRole("link", { name: "ONB-1 Task 1" })).toBeTruthy();
    expect(columnNames()).toEqual(["To Do", "In Progress", "Review", "Done"]);
    expect(screen.getByText("Moving tasks to Done…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a task to Review" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add a task to Done" })).toBeTruthy();

    // "Move to…" offers only the live columns.
    fireEvent.click(screen.getByRole("button", { name: /Task actions$/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      [...(within(dialog).getByLabelText("Column") as HTMLSelectElement).options].map(
        (o) => o.text,
      ),
    ).toEqual(["To Do", "In Progress", "Done"]);
  });

  it("refuses a drop into it and keeps the card where it was", async () => {
    layOutBoard();
    const calls = mockFetch(
      board([
        task({ number: 1 }),
        task({ number: 2, columnId: "wfc_review", statusCategory: "in_progress" }),
      ]),
    );
    renderApp("/workspace/eng/p/ONB/board");
    await within(await screen.findByRole("list", { name: "Review" })).findByRole("link", {
      name: "ONB-2 Task 2",
    });
    // To Do → In Progress (empty) → Review's card.
    await keyboardDrag(await screen.findByRole("button", { name: "Move ONB-1" }), [
      "ArrowRight",
      "ArrowRight",
    ]);
    expect(await screen.findByText("This column is being removed.")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "To Do" })).getByRole("link", {
        name: "ONB-1 Task 1",
      }),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/move")).toHaveLength(0);
  });

  it("lets a card be dragged out of it", async () => {
    layOutBoard();
    const moved = task({ number: 2, columnId: "wfc_done", statusCategory: "done", rank: "z0" });
    const calls = mockFetch(
      board(
        [
          task({ number: 2, columnId: "wfc_review", statusCategory: "in_progress" }),
          task({ number: 3, columnId: "wfc_done", statusCategory: "done" }),
        ],
        { "POST /api/workspaces/eng/tasks/ONB-2/move": () => json({ task: moved }) },
      ),
    );
    renderApp("/workspace/eng/p/ONB/board");
    await within(await screen.findByRole("list", { name: "Done" })).findByRole("link", {
      name: "ONB-3 Task 3",
    });
    // Onto Done's card: the keyboard drops on the nearest card (feature 005's collision).
    await keyboardDrag(await screen.findByRole("button", { name: "Move ONB-2" }), ["ArrowRight"]);
    await waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-2/move")[0]?.body).toEqual({
        columnId: "wfc_done",
        before: null,
        after: "ONB-3",
      }),
    );
    expect(
      await within(screen.getByRole("list", { name: "Done" })).findByRole("link", {
        name: "ONB-2 Task 2",
      }),
    ).toBeTruthy();
  });

  it("treats the server's COLUMN_REMOVING the same way and refetches the columns", async () => {
    const calls = mockFetch(
      board([task({ number: 1 })], {
        "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
          json({ code: "COLUMN_REMOVING", message: "This column is being removed." }, 409),
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("button", { name: /Task actions$/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Column"), { target: { value: "wfc_done" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    expect(await screen.findByText("This column is being removed.")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "To Do" })).getByRole("link", {
        name: "ONB-1 Task 1",
      }),
    ).toBeTruthy();
    await waitFor(() => expect(callsTo(calls, "GET", BASE).length).toBeGreaterThan(1));
  });
});

describe("WORKFLOW_CHANGED", () => {
  it("refetches the project's columns and their tasks", async () => {
    let columns = COLUMNS;
    const calls = mockFetch(
      projectHandlers([task({ number: 1 })], {
        extra: { [`GET ${BASE}`]: () => json({ project: PROJECT, columns, movingColumns: [] }) },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("list", { name: "In Progress" });
    const pagesBefore = callsTo(calls, "GET", `${BASE}/columns/wfc_todo/tasks`).length;
    columns = COLUMNS.map((c) => (c.id === "wfc_in_progress" ? { ...c, name: "Doing" } : c));
    act(() =>
      applyProjectMessage(queryClient, "eng", {
        type: "WORKFLOW_CHANGED",
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
      }),
    );
    expect(await screen.findByRole("list", { name: "Doing" })).toBeTruthy();
    await waitFor(() =>
      expect(callsTo(calls, "GET", `${BASE}/columns/wfc_todo/tasks`).length).toBeGreaterThan(
        pagesBefore,
      ),
    );
  });
});
