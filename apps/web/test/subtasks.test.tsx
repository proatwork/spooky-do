/**
 * Feature 003 User Story 3 and feature 005's Subtasks section (research R15, FR-007b, FR-007c):
 * the "{done}/{total}" header, the inline add field, ticking subtasks done and back, the path.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Call, callsTo, json, mockFetch, renderApp } from "./helpers";
import { COLUMNS, PROJECT, projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const BASE = "/api/workspaces/eng/projects/ONB";
const parent = task({ number: 1, title: "Prepare laptop", progress: { done: 1, total: 3 } });
const order = task({ number: 2, title: "Order hardware", parentId: "t1", depth: 2 });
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

interface Options {
  role?: string;
  columns?: typeof COLUMNS;
  project?: Partial<typeof PROJECT>;
  children?: ReturnType<typeof task>[];
  extra?: Record<string, (body: unknown, url: URL) => Response | Promise<Response>>;
}

/** The task's full page, with `children` as its subtasks. */
function detail(t: ReturnType<typeof task>, opts: Options = {}): Call[] {
  const columns = opts.columns ?? COLUMNS;
  return mockFetch(
    projectHandlers([t], {
      role: opts.role,
      extra: {
        [`GET ${BASE}`]: () => json({ project: { ...PROJECT, ...opts.project }, columns }),
        [`GET /api/workspaces/eng/tasks/${t.ref}`]: () => json({ task: t, projectArchived: false }),
        [`GET ${BASE}/tasks`]: (_: unknown, url: URL) =>
          json({
            items: url.searchParams.get("parent") === t.ref ? (opts.children ?? [order]) : [],
            nextCursor: null,
          }),
        ...opts.extra,
      },
    }),
  );
}

describe("the Subtasks section", () => {
  it("shows the header with done of total over all descendants, and each subtask's row", async () => {
    detail(parent);
    renderApp("/workspace/eng/t/ONB-1");
    const heading = await screen.findByRole("heading", { level: 2, name: "Subtasks" });
    expect(heading.parentElement?.textContent).toContain("1/3");
    const link = await screen.findByRole("link", { name: "Order hardware" });
    expect(link.getAttribute("href")).toBe("/workspace/eng/t/ONB-2");
    const row = link.closest("li") as HTMLElement;
    expect(within(row).getByRole("img", { name: "Unassigned" })).toBeTruthy();
    expect(within(row).getByRole("checkbox", { name: "Mark Order hardware done" })).toBeTruthy();
    expect(within(row).getByText("To Do").className).toContain("sr-only");
  });

  it("adds subtasks from the inline field, which stays open until Escape", async () => {
    const calls = detail(parent, {
      extra: {
        [`POST ${BASE}/tasks`]: (body) =>
          json({ task: task({ number: 9, parentId: "t1", ...(body as object) }) }, 201),
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    const plus = await screen.findByRole("button", { name: "Add a subtask" });
    fireEvent.click(plus);
    const field = await screen.findByRole("textbox", { name: "Add a subtask" });
    expect(document.activeElement).toBe(field);

    fireEvent.change(field, { target: { value: "Install software" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", `${BASE}/tasks`)[0]?.body).toEqual({
        title: "Install software",
        parent: "ONB-1",
      }),
    );
    await vi.waitFor(() => expect((field as HTMLInputElement).value).toBe(""));
    expect(document.activeElement).toBe(field);

    fireEvent.change(field, { target: { value: "Set up mail" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await vi.waitFor(() => expect(callsTo(calls, "POST", `${BASE}/tasks`)).toHaveLength(2));

    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Add a subtask" })).toBeNull();
    expect(document.activeElement).toBe(plus);
  });

  it("closes the field with Cancel, returning focus to the +", async () => {
    detail(parent);
    renderApp("/workspace/eng/t/ONB-1");
    const plus = await screen.findByRole("button", { name: "Add a subtask" });
    fireEvent.click(plus);
    await screen.findByRole("textbox", { name: "Add a subtask" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Add a subtask" })).toBeNull();
    expect(document.activeElement).toBe(plus);
  });

  it("puts a subtask at the top of its column on a board that shows subtasks", async () => {
    const created = task({ number: 9, title: "Set up mail", parentId: "t1", depth: 2 });
    let loads = 0;
    const calls = detail(parent, {
      project: { showSubtasksOnBoard: true },
      extra: {
        [`POST ${BASE}/tasks`]: () => json({ task: created }, 201),
        // The first load lists an older card; the refetch after adding never answers, so only
        // the client's own insertion can put the new card on top.
        [`GET ${BASE}/columns/wfc_todo/tasks`]: () =>
          loads++ === 0
            ? json({ items: [task({ number: 8, title: "Older" })], nextCursor: null, total: 1 })
            : new Promise<Response>(() => {}),
      },
    });
    renderApp("/workspace/eng/p/ONB/board?task=ONB-1");
    const drawer = await screen.findByRole("dialog", { name: "Prepare laptop" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Add a subtask" }));
    const field = await within(drawer).findByRole("textbox", { name: "Add a subtask" });
    fireEvent.change(field, { target: { value: "Set up mail" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", `${BASE}/tasks`)[0]?.body).toEqual({
        title: "Set up mail",
        parent: "ONB-1",
        position: "top",
      }),
    );
    const column = screen.getByRole("list", { name: "To Do" });
    await vi.waitFor(() =>
      expect(within(column).getAllByRole("link")[0]?.textContent).toContain("Set up mail"),
    );
    // Counted in the header, and showing where it sits.
    const first = within(column).getAllByRole("listitem")[0] as HTMLElement;
    expect(first.textContent).toContain("Prepare laptop");
    expect(
      screen.getByRole("heading", { level: 2, name: /^To Do/, hidden: true }).textContent,
    ).toContain("2 tasks");
  });

  it("offers no + to Viewers, on archived tasks, or at the depth limit", async () => {
    detail(parent, { role: "viewer" });
    renderApp("/workspace/eng/t/ONB-1");
    await screen.findByRole("heading", { level: 2, name: "Subtasks" });
    await screen.findByRole("link", { name: "Order hardware" });
    expect(screen.queryByRole("button", { name: "Add a subtask" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("offers no + on an archived task", async () => {
    detail(
      task({
        number: 1,
        title: "Prepare laptop",
        progress: { done: 1, total: 3 },
        archivedAt: 5,
        archivedBy: "u1",
      }),
    );
    renderApp("/workspace/eng/t/ONB-1");
    await screen.findByRole("link", { name: "Order hardware" });
    expect(screen.queryByRole("button", { name: "Add a subtask" })).toBeNull();
  });

  it("offers no + at the depth limit", async () => {
    const deepest = task({ number: 7, title: "Deepest", depth: 5, parentId: "t6" });
    detail(deepest, { children: [] });
    renderApp("/workspace/eng/t/ONB-7");
    await screen.findByRole("heading", { level: 2, name: "Subtasks" });
    expect(screen.queryByRole("button", { name: "Add a subtask" })).toBeNull();
  });
});

describe("ticking subtasks done", () => {
  const withCancelledFirst = [
    COLUMNS[0],
    COLUMNS[1],
    { id: "wfc_cancelled", name: "Cancelled", category: "cancelled", color: "neutral" },
    COLUMNS[2],
  ] as typeof COLUMNS;

  it("moves a ticked subtask to the first done column, never Cancelled when Done exists", async () => {
    let release = () => {};
    const answered = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = detail(parent, {
      columns: withCancelledFirst,
      extra: {
        "POST /api/workspaces/eng/tasks/ONB-2/move": async () => {
          await answered;
          return json({ task: { ...order, columnId: "wfc_done", statusCategory: "done" } });
        },
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    const box = await screen.findByRole("checkbox", { name: "Mark Order hardware done" });
    fireEvent.click(box);
    // Ticked at once, before the server answers.
    await vi.waitFor(() =>
      expect(
        (screen.getByRole("checkbox", { name: "Mark Order hardware not done" }) as HTMLInputElement)
          .checked,
      ).toBe(true),
    );
    release();
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-2/move")[0]?.body).toEqual({
        columnId: "wfc_done",
      }),
    );
  });

  it("moves an unticked subtask to the first to-do column", async () => {
    const finished = { ...order, columnId: "wfc_done", statusCategory: "done" };
    const calls = detail(parent, {
      children: [finished],
      extra: {
        "POST /api/workspaces/eng/tasks/ONB-2/move": () => json({ task: order }),
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Mark Order hardware not done" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-2/move")[0]?.body).toEqual({
        columnId: "wfc_todo",
      }),
    );
  });

  it("asks first when the subtask has open subtasks of its own", async () => {
    const busy = { ...order, progress: { done: 0, total: 2 } };
    const calls = detail(parent, {
      children: [busy],
      extra: {
        "POST /api/workspaces/eng/tasks/ONB-2/move": () =>
          json({ task: { ...busy, columnId: "wfc_done", statusCategory: "done" } }),
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Mark Order hardware done" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Order hardware still has 2 open subtasks. Move it to Done anyway? The subtasks stay as they are.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-2/move")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Move anyway" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-2/move")).toHaveLength(1),
    );
  });

  it("puts the box back and says so when the move fails", async () => {
    detail(parent, {
      extra: {
        "POST /api/workspaces/eng/tasks/ONB-2/move": () =>
          json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    const box = await screen.findByRole("checkbox", { name: "Mark Order hardware done" });
    fireEvent.click(box);
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(
      (screen.getByRole("checkbox", { name: "Mark Order hardware done" }) as HTMLInputElement)
        .checked,
    ).toBe(false);
  });

  it("offers no checkbox when the template has no done column", async () => {
    const noDone = COLUMNS.filter((c) => c.category !== "done");
    detail(parent, { columns: noDone });
    renderApp("/workspace/eng/t/ONB-1");
    await screen.findByRole("link", { name: "Order hardware" });
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("assigning subtasks from their rows", () => {
  const ASSIGNEES = "/api/workspaces/eng/tasks/ONB-2/assignees";
  const unassigned = "Assignees of Order hardware: Unassigned";

  it("assigns someone from the row's avatar, and shows them at once", async () => {
    // The server keeps the change, so the reload after the save shows it too.
    const saved = { ...order };
    const calls = detail(parent, {
      children: [saved],
      extra: {
        [`PUT ${ASSIGNEES}`]: (body) => {
          Object.assign(saved, {
            assignees: (body as { userIds: string[] }).userIds.map((userId) => ({
              userId,
              name: "Bo Li",
              image: null,
              inWorkspace: true,
            })),
          });
          return json({ task: saved });
        },
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("button", { name: unassigned }));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Li" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", ASSIGNEES)[0]?.body).toEqual({ userIds: ["u2"] }),
    );
    expect(
      await screen.findByRole("button", { name: "Assignees of Order hardware: Bo Li" }),
    ).toBeTruthy();
  });

  it("puts the avatars back and says so when the save fails", async () => {
    detail(parent, {
      extra: {
        [`PUT ${ASSIGNEES}`]: () =>
          json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("button", { name: unassigned }));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Li" }));
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(screen.getByRole("button", { name: unassigned })).toBeTruthy();
  });

  it("sends quick selections one after another, each with the whole list", async () => {
    const names: Record<string, string> = { u1: "Ana Pop", u2: "Bo Li" };
    const saved = { ...order };
    const calls = detail(parent, {
      children: [saved],
      extra: {
        [`PUT ${ASSIGNEES}`]: (body) => {
          Object.assign(saved, {
            assignees: (body as { userIds: string[] }).userIds.map((userId) => ({
              userId,
              name: names[userId],
              image: null,
              inWorkspace: true,
            })),
          });
          return json({ task: saved });
        },
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("button", { name: unassigned }));
    fireEvent.click(await screen.findByRole("option", { name: "Ana Pop" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Li" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", ASSIGNEES).map((c) => c.body)).toEqual([
        { userIds: ["u1"] },
        { userIds: ["u1", "u2"] },
      ]),
    );
    expect(
      await screen.findByRole("button", { name: "Assignees of Order hardware: Ana Pop, Bo Li" }),
    ).toBeTruthy();
  });

  it("shows Viewers the avatars without a picker, and doesn't load the members", async () => {
    const calls = detail(parent, { role: "viewer" });
    renderApp("/workspace/eng/t/ONB-1");
    const link = await screen.findByRole("link", { name: "Order hardware" });
    const row = link.closest("li") as HTMLElement;
    expect(within(row).getByRole("img", { name: "Unassigned" })).toBeTruthy();
    expect(within(row).queryByRole("button")).toBeNull();
    expect(callsTo(calls, "GET", "/api/workspaces/eng/members")).toHaveLength(0);
  });
});

describe("a subtask's place in the hierarchy", () => {
  it("says which task it's a subtask of, and shows the whole path as links", async () => {
    detail(child, { children: [] });
    renderApp("/workspace/eng/t/ONB-4");
    const path = await screen.findByRole("navigation", { name: "Task path" });
    expect(
      within(path)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Onboarding", "Prepare laptop", "Install software"]);
    const parentLink = screen
      .getAllByRole("link", { name: "Install software" })
      .find((l) => !path.contains(l));
    expect(parentLink?.closest("p")?.textContent).toBe("Subtask of Install software");
    expect(parentLink?.getAttribute("href")).toBe("/workspace/eng/t/ONB-2");
  });

  it("moves to another parent from Task actions, and shows why a move is refused", async () => {
    const calls = detail(child, {
      children: [],
      extra: {
        "POST /api/workspaces/eng/tasks/ONB-4/reparent": () =>
          json(
            { code: "HIERARCHY_CYCLE", message: "A task can't go under one of its own subtasks." },
            422,
          ),
      },
    });
    renderApp("/workspace/eng/t/ONB-4");
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to parent…" }));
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
      extra: {
        "POST /api/workspaces/eng/tasks/ONB-1/move": () =>
          json({ task: { ...parent, columnId: "wfc_done", statusCategory: "done" } }),
      },
    });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("button", { name: "Status: To Do" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));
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
