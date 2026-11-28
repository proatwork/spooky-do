/**
 * Feature 005 User Story 1: the task drawer over the board, the list and the Activity view
 * (FR-001–FR-007; research R3–R5; contracts/ui-contract.md "Task drawer", "Links to a task").
 */
import "../src/i18n";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyProjectMessage } from "../src/lib/project-live";
import { type Call, callsTo, json, mockFetch, NOT_FOUND_BODY, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { commentEntry, page } from "./support/timeline";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const BASE = "/api/workspaces/eng/projects/ONB";
const laptop = task({ number: 1, title: "Prepare laptop", priority: "high" });

function board(
  t = laptop,
  {
    role = "member",
    extra = {},
    projectArchived = false,
  }: {
    role?: string;
    extra?: Record<string, (body: unknown, url: URL) => Response | Promise<Response>>;
    projectArchived?: boolean;
  } = {},
): Call[] {
  return mockFetch(
    projectHandlers([t], {
      role,
      extra: {
        [`GET /api/workspaces/eng/tasks/${t.ref}`]: () => json({ task: t, projectArchived }),
        [`GET ${BASE}/tasks`]: () => json({ items: [], nextCursor: null }),
        ...extra,
      },
    }),
  );
}

const drawer = () => screen.findByRole("dialog", { name: "Prepare laptop" });

describe("opening a task from the board", () => {
  it("opens the drawer with ?task= in the address and the card's title and chips at once", async () => {
    let release = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    board(laptop, {
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": async () => {
          await slow;
          return json({ task: { ...laptop, description: "Order it" }, projectArchived: false });
        },
      },
    });
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    const card = await screen.findByRole("link", { name: "ONB-1 Prepare laptop" });
    expect(card.getAttribute("href")).toBe("/workspace/eng/p/ONB/board?task=ONB-1");
    fireEvent.click(card);

    const panel = await drawer();
    expect(router.state.location.search).toEqual({ task: "ONB-1" });
    // From the cached card, before the task itself has loaded (SC-004).
    expect(within(panel).getByRole("heading", { level: 2, name: "Prepare laptop" })).toBeTruthy();
    // Shown, but not editable until the task has loaded.
    expect(within(panel).getByText("High")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Priority: High" })).toBeNull();
    expect(within(panel).queryByText("Order it")).toBeNull();
    release();
    expect(await within(panel).findByText("Order it")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Priority: High" })).toBeTruthy();
  });

  it("holds, in order, the number, Follow, Archive, Open full page, Task actions and Close task", async () => {
    board();
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    await within(panel).findByRole("button", { name: "Archive" });
    const header = panel.querySelector("header") as HTMLElement;
    expect(header.textContent).toContain("ONB-1");
    // The number is in the header only, not again above the title.
    expect(within(panel).getAllByText("ONB-1")).toHaveLength(1);
    const controls = [...header.querySelectorAll("button, a")].map(
      (el) => el.getAttribute("aria-label") ?? el.textContent,
    );
    expect(controls).toEqual(["Follow", "Archive", "Open full page", "Task actions", "Close task"]);
    expect(within(header).getByRole("link", { name: "Open full page" }).getAttribute("href")).toBe(
      "/workspace/eng/t/ONB-1",
    );
    fireEvent.click(within(header).getByRole("button", { name: "Task actions" }));
    expect(await screen.findByRole("menuitem", { name: "Move to parent…" })).toBeTruthy();
  });

  it("puts Subtasks and Activity one level below the drawer's title", async () => {
    board();
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    expect(await within(panel).findByRole("heading", { level: 3, name: "Subtasks" })).toBeTruthy();
    expect(within(panel).getByRole("heading", { level: 3, name: "Activity" })).toBeTruthy();
    expect(
      within(panel)
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["Prepare laptop"]);
  });

  it("closes with Close task, dropping task from the address, and focus returns to the card", async () => {
    board();
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    const card = await screen.findByRole("link", { name: "ONB-1 Prepare laptop" });
    card.focus();
    fireEvent.click(card);
    const panel = await drawer();
    fireEvent.click(within(panel).getByRole("button", { name: "Close task" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.search).toEqual({});
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("link", { name: "ONB-1 Prepare laptop" }),
      ),
    );
  });

  it("closes with Escape", async () => {
    board();
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("link", { name: "ONB-1 Prepare laptop" }));
    const panel = await drawer();
    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.search).toEqual({});
  });

  it("closes with a click outside it", async () => {
    board();
    renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("link", { name: "ONB-1 Prepare laptop" }));
    await drawer();
    const outside = document.body;
    fireEvent.pointerDown(outside);
    fireEvent.mouseDown(outside);
    fireEvent.pointerUp(outside);
    fireEvent.mouseUp(outside);
    fireEvent.click(outside);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes with Back when it was opened in the app", async () => {
    board();
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("link", { name: "ONB-1 Prepare laptop" }));
    await drawer();
    act(() => router.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/workspace/eng/p/ONB/board");
  });

  it("replaces the address when it was opened from a link, so Back doesn't reopen it", async () => {
    board();
    const { router } = renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    const length = router.history.length;
    fireEvent.click(within(panel).getByRole("button", { name: "Close task" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.search).toEqual({});
    expect(router.history.length).toBe(length);
  });

  const CLOSES = {
    escape: (panel: HTMLElement) => fireEvent.keyDown(panel, { key: "Escape" }),
    "close task": (panel: HTMLElement) =>
      fireEvent.click(within(panel).getByRole("button", { name: "Close task" })),
    "an outside click": () => {
      for (const type of ["pointerDown", "mouseDown", "pointerUp", "mouseUp", "click"] as const) {
        fireEvent[type](document.body);
      }
    },
    back: (_: HTMLElement, router: { history: { back: () => void } }) =>
      act(() => router.history.back()),
  };

  it.each(Object.keys(CLOSES) as (keyof typeof CLOSES)[])(
    "saves a title and a description being edited when the drawer closes by %s",
    async (how) => {
      const calls = board(laptop, {
        extra: {
          "PATCH /api/workspaces/eng/tasks/ONB-1": (body) =>
            json({ task: { ...laptop, ...(body as object) } }),
        },
      });
      const { router } = renderApp("/workspace/eng/p/ONB/board");
      fireEvent.click(await screen.findByRole("link", { name: "ONB-1 Prepare laptop" }));
      const panel = await drawer();
      fireEvent.click(await within(panel).findByRole("button", { name: "Edit Description" }));
      fireEvent.change(within(panel).getByRole("textbox", { name: "Description" }), {
        target: { value: "Order it today" },
      });
      fireEvent.click(within(panel).getByRole("button", { name: "Edit Title" }));
      fireEvent.change(within(panel).getByRole("textbox", { name: "Title" }), {
        target: { value: "Prepare the laptop" },
      });
      CLOSES[how](panel, router);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() =>
        expect(
          callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1").map((c) => c.body),
        ).toEqual(
          expect.arrayContaining([
            { title: "Prepare the laptop" },
            { description: "Order it today" },
          ]),
        ),
      );
    },
  );

  it("keeps the drawer open when Escape only cancels an edit inside it", async () => {
    board();
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    fireEvent.click(await within(panel).findByRole("button", { name: "Edit Title" }));
    fireEvent.keyDown(within(panel).getByRole("textbox", { name: "Title" }), { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Prepare laptop" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Edit Title" })).toBeTruthy();
  });
});

describe("edits the drawer keeps", () => {
  it("saves a cleared description when the drawer closes by Back", async () => {
    const written = { ...laptop, description: "Order it" };
    const calls = board(written, {
      extra: {
        "PATCH /api/workspaces/eng/tasks/ONB-1": (body) =>
          json({ task: { ...written, ...(body as object) } }),
      },
    });
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("link", { name: "ONB-1 Prepare laptop" }));
    const panel = await drawer();
    fireEvent.click(await within(panel).findByRole("button", { name: "Edit Description" }));
    fireEvent.change(within(panel).getByRole("textbox", { name: "Description" }), {
      target: { value: "" },
    });
    act(() => router.history.back());
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1")[0]?.body).toEqual({
        description: "",
      }),
    );
  });

  it("keeps the drawer open when Escape cancels a comment edit", async () => {
    board(laptop, {
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1/timeline": () =>
          json(page([commentEntry({ body: "First thoughts" })])),
      },
    });
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    fireEvent.click(await within(panel).findByRole("button", { name: /Comment actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const box = await within(panel).findByRole("combobox", { name: "Edit comment" });
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() =>
      expect(within(panel).queryByRole("combobox", { name: "Edit comment" })).toBeNull(),
    );
    expect(screen.getByRole("dialog", { name: "Prepare laptop" })).toBeTruthy();
  });
});

describe("after the drawer closes", () => {
  it("stops refetching its task on live messages", async () => {
    const calls = board();
    const { queryClient } = renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("link", { name: "ONB-1 Prepare laptop" }));
    const panel = await drawer();
    fireEvent.click(within(panel).getByRole("button", { name: "Close task" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const before = callsTo(calls, "GET", "/api/workspaces/eng/tasks/ONB-1").length;
    act(() =>
      applyProjectMessage(queryClient, "eng", {
        type: "TASK_MOVED",
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
        ref: "ONB-1",
      }),
    );
    // The board refetches its column; the closed drawer's task isn't fetched again.
    await waitFor(() =>
      expect(
        callsTo(calls, "GET", "/api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks").length,
      ).toBeGreaterThan(1),
    );
    expect(callsTo(calls, "GET", "/api/workspaces/eng/tasks/ONB-1")).toHaveLength(before);
  });
});

describe("links to a task (research R4)", () => {
  it("keeps ?task= through the project's own address", async () => {
    board();
    const { router } = renderApp("/workspace/eng/p/ONB?task=ONB-1");
    await drawer();
    expect(router.state.location.pathname).toBe("/workspace/eng/p/ONB/board");
    expect(router.state.location.search).toEqual({ task: "ONB-1" });
  });

  it("opens list rows in the drawer over the list", async () => {
    board(laptop, {
      extra: {
        [`GET ${BASE}/tasks`]: (_: unknown, url: URL) =>
          json({
            items: url.searchParams.get("parent") === "root" ? [laptop] : [],
            nextCursor: null,
          }),
      },
    });
    const { router } = renderApp("/workspace/eng/p/ONB/list");
    const row = await screen.findByRole("link", { name: "ONB-1 Prepare laptop" });
    expect(row.getAttribute("href")).toBe("/workspace/eng/p/ONB/list?task=ONB-1");
    fireEvent.click(row);
    await drawer();
    expect(router.state.location.pathname).toBe("/workspace/eng/p/ONB/list");
  });

  it("sends a subtask's parent, its path and its subtasks to their full pages", async () => {
    const sub = task({
      number: 2,
      title: "Order hardware",
      parentId: "t1",
      depth: 2,
      ancestors: [{ id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop" }],
    });
    board(sub, {
      extra: {
        [`GET ${BASE}/tasks`]: (_: unknown, url: URL) =>
          json({
            items:
              url.searchParams.get("parent") === "ONB-2"
                ? [task({ number: 3, title: "Pick a model", parentId: "t2", depth: 3 })]
                : [],
            nextCursor: null,
          }),
      },
    });
    renderApp("/workspace/eng/p/ONB/board?task=ONB-2");
    const panel = await screen.findByRole("dialog", { name: "Order hardware" });
    const hrefs = within(panel)
      .getAllByRole("link", { name: "Prepare laptop" })
      .map((l) => l.getAttribute("href"));
    expect(hrefs).toEqual(["/workspace/eng/t/ONB-1", "/workspace/eng/t/ONB-1"]);
    expect(
      (await within(panel).findByRole("link", { name: "Pick a model" })).getAttribute("href"),
    ).toBe("/workspace/eng/t/ONB-3");
  });
});

describe("read-only drawers", () => {
  it("shows Viewers everything and lets them change nothing", async () => {
    board(laptop, { role: "viewer" });
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    expect(
      await within(panel).findByText(
        "You're a Viewer here, so you can see tasks but not change them.",
      ),
    ).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /^Priority:/ })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Archive" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Edit Title" })).toBeNull();
    expect(within(panel).getByRole("link", { name: "Open full page" })).toBeTruthy();
  });

  it("is read-only for an archived task", async () => {
    board(task({ number: 1, title: "Prepare laptop", archivedAt: 5, archivedBy: "u2" }));
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    expect(
      await within(panel).findByText("This task is archived, so comments are closed."),
    ).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Edit Title" })).toBeNull();
  });

  it("is read-only in an archived project", async () => {
    board(laptop, { projectArchived: true });
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    expect(
      await within(panel).findByText(
        "This project is archived, so it's read-only. A workspace admin can restore it.",
      ),
    ).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /^Status:/ })).toBeNull();
  });

  it("stays open and turns read-only when someone else archives the task", async () => {
    let archived = false;
    board(laptop, {
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": () =>
          json({
            task: archived ? { ...laptop, archivedAt: 5, archivedBy: "u2" } : laptop,
            projectArchived: false,
          }),
      },
    });
    const { queryClient } = renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    await within(panel).findByRole("button", { name: "Edit Title" });
    archived = true;
    act(() =>
      applyProjectMessage(queryClient, "eng", {
        type: "TASK_ARCHIVED",
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
        ref: "ONB-1",
        byName: "Bo Li",
      }),
    );
    expect(await within(panel).findByText("Bo Li archived this task.")).toBeTruthy();
    await waitFor(() =>
      expect(within(panel).queryByRole("button", { name: "Edit Title" })).toBeNull(),
    );
    expect(screen.getByRole("dialog", { name: "Prepare laptop" })).toBeTruthy();
  });

  it("follows a live move to another column in its status chip", async () => {
    let moved = false;
    board(laptop, {
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": () =>
          json({
            task: moved ? { ...laptop, columnId: "wfc_done", statusCategory: "done" } : laptop,
            projectArchived: false,
          }),
      },
    });
    const { queryClient } = renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const panel = await drawer();
    expect(await within(panel).findByRole("button", { name: "Status: To Do" })).toBeTruthy();
    moved = true;
    act(() =>
      applyProjectMessage(queryClient, "eng", {
        type: "TASK_MOVED",
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
        ref: "ONB-1",
      }),
    );
    expect(await within(panel).findByRole("button", { name: "Status: Done" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Prepare laptop" })).toBeTruthy();
  });
});

describe("a task that can't be seen", () => {
  it("says so in place of the drawer and drops task from the address", async () => {
    board(laptop, {
      extra: { "GET /api/workspaces/eng/tasks/ONB-99": () => json(NOT_FOUND_BODY, 404) },
    });
    const { router } = renderApp("/workspace/eng/p/ONB/board?task=ONB-99");
    const notice = await screen.findByText(
      "We couldn't find that. It may not exist, or you may not have access to it.",
    );
    expect(notice.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("says so for a malformed ?task= followed inside the app", async () => {
    board();
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("link", { name: "ONB-1 Prepare laptop" });
    await act(() =>
      router.navigate({
        to: "/workspace/$id/p/$key/board",
        params: { id: "eng", key: "ONB" },
        search: { task: "FOO" },
      }),
    );
    expect(
      await screen.findByText(
        "We couldn't find that. It may not exist, or you may not have access to it.",
      ),
    ).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("treats another project's task as not found, without fetching it", async () => {
    const calls = board();
    const { router } = renderApp("/workspace/eng/p/ONB/board?task=HR-3");
    expect(
      await screen.findByText(
        "We couldn't find that. It may not exist, or you may not have access to it.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(callsTo(calls, "GET", "/api/workspaces/eng/tasks/HR-3")).toHaveLength(0);
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("drops the notice when the person moves to another view", async () => {
    board(laptop, {
      extra: { "GET /api/workspaces/eng/tasks/ONB-99": () => json(NOT_FOUND_BODY, 404) },
    });
    const { router } = renderApp("/workspace/eng/p/ONB/board?task=ONB-99");
    const sentence = "We couldn't find that. It may not exist, or you may not have access to it.";
    await screen.findByText(sentence);
    await act(() =>
      router.navigate({ to: "/workspace/$id/p/$key/list", params: { id: "eng", key: "ONB" } }),
    );
    await waitFor(() => expect(screen.queryByText(sentence)).toBeNull());
  });
});
