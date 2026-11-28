/**
 * Feature 005 User Story 2: the new-task dialog from a column's "+" (FR-008–FR-013, FR-016;
 * contracts/ui-contract.md "New-task dialog"; data-model.md "Browser state").
 */
import "../src/i18n";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CREATE_MORE_KEY } from "../src/components/tasks/NewTaskDialog";
import { taskKeys } from "../src/lib/tasks";
import { type Call, callsTo, json, mockFetch, renderApp } from "./helpers";
import { PROJECT, projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const BASE = "/api/workspaces/eng/projects/ONB";
const existing = task({ number: 1, title: "Prepare laptop", columnId: "wfc_in_progress" });

function serve(
  opts: {
    role?: string;
    archived?: boolean;
    create?: (body: unknown) => Response | Promise<Response>;
  } = {},
): Call[] {
  let next = 10;
  return mockFetch(
    projectHandlers([existing], {
      role: opts.role,
      extra: {
        ...(opts.archived
          ? {
              [`GET ${BASE}`]: () =>
                json({
                  project: { ...PROJECT, archivedAt: 5, archivedBy: "u1" },
                  columns: [{ id: "wfc_todo", name: "To Do", category: "todo", color: "neutral" }],
                }),
            }
          : {}),
        [`POST ${BASE}/tasks`]:
          opts.create ??
          ((body) => {
            const b = body as { title: string; columnId: string; priority?: string };
            return json(
              {
                task: task({
                  number: ++next,
                  title: b.title,
                  columnId: b.columnId,
                  priority: b.priority ?? "none",
                }),
              },
              201,
            );
          }),
      },
    }),
  );
}

async function openDialog(column = "In Progress") {
  fireEvent.click(await screen.findByRole("button", { name: `Add a task to ${column}` }));
  return screen.findByRole("dialog", { name: "ONB › New task" });
}

describe("the new-task dialog", () => {
  it("opens from a column's + with that column's status and focus in the title", async () => {
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    const title = within(dialog).getByRole("textbox", { name: "Task title" });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(within(dialog).getByRole("button", { name: "Status: In Progress" })).toBeTruthy();
    expect(
      within(dialog).getByRole("textbox", { name: "Description" }).getAttribute("placeholder"),
    ).toBe("Add a description…");
    expect(within(dialog).getByRole("checkbox", { name: "Create more" })).toBeTruthy();
  });

  it("creates with every value on Ctrl/Cmd+Enter, at the top of its column at once", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = serve({
      create: async (body) => {
        await held;
        const b = body as { title: string; columnId: string };
        return json({ task: task({ number: 12, title: b.title, columnId: b.columnId }) }, 201);
      },
    });
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "Order a bag" },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Description" }), {
      target: { value: "A **sturdy** one" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Priority: No priority" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "High" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Assignees: Unassigned" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Li" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Due date: No due date" }));
    fireEvent.change(await screen.findByLabelText("Due date", { exact: true }), {
      target: { value: "2099-12-04" },
    });
    fireEvent.keyDown(within(dialog).getByRole("textbox", { name: "Task title" }), {
      key: "Enter",
      ctrlKey: true,
    });

    // On the board before the server has answered (FR-016).
    const column = screen.getByRole("list", { name: "In Progress", hidden: true });
    await waitFor(() =>
      expect(within(column).getAllByRole("listitem", { hidden: true })[0]?.textContent).toContain(
        "Order a bag",
      ),
    );
    expect(callsTo(calls, "POST", `${BASE}/tasks`)[0]?.body).toEqual({
      title: "Order a bag",
      columnId: "wfc_in_progress",
      description: "A **sturdy** one",
      priority: "high",
      dueDate: "2099-12-04",
      assigneeIds: ["u2"],
      position: "top",
    });
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      within(screen.getByRole("list", { name: "In Progress" }))
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["ONB-12 Order a bag", "ONB-1 Prepare laptop"]);
  });

  it("keeps the new card when an older refetch of its column lands after the save", async () => {
    let loads = 0;
    let saved = false;
    const created = task({ number: 12, title: "Order a bag", columnId: "wfc_in_progress" });
    let releaseStale = () => {};
    const stale = new Promise<void>((resolve) => {
      releaseStale = resolve;
    });
    mockFetch(
      projectHandlers([existing], {
        extra: {
          [`GET ${BASE}/columns/wfc_in_progress/tasks`]: async () => {
            // The first load answers; a refetch started before the create answers late, with
            // the column as it was before the write.
            if (loads++ === 1) await stale;
            const items = saved ? [created, existing] : [existing];
            return json({ items, nextCursor: null, total: items.length });
          },
          [`POST ${BASE}/tasks`]: () => {
            saved = true;
            return json({ task: created }, 201);
          },
        },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("link", { name: "ONB-1 Prepare laptop" });
    act(() => {
      void queryClient.invalidateQueries({
        queryKey: taskKeys.column("eng", "ONB", "wfc_in_progress"),
      });
    });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "Order a bag" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    releaseStale();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByRole("link", { name: "ONB-12 Order a bag" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: /^In Progress/ }).textContent).toContain(
      "2 tasks",
    );
    // The cancelled refetch is made again once the save is done, so the column stays current.
    await waitFor(() => expect(loads).toBe(3));
  });

  it("loads a column whose first page was on its way when the task was created", async () => {
    let releaseFirst = () => {};
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let loads = 0;
    let saved = false;
    const created = task({ number: 12, title: "Order a bag", columnId: "wfc_in_progress" });
    mockFetch(
      projectHandlers([existing], {
        extra: {
          [`GET ${BASE}/columns/wfc_in_progress/tasks`]: async () => {
            if (loads++ === 0) await first;
            const items = saved ? [created, existing] : [existing];
            return json({ items, nextCursor: null, total: items.length });
          },
          [`POST ${BASE}/tasks`]: () => {
            saved = true;
            return json({ task: created }, 201);
          },
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "Order a bag" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    releaseFirst();
    // Not left on its skeleton: the column loads again, with the new task in it.
    expect(await screen.findByRole("link", { name: "ONB-12 Order a bag" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "ONB-1 Prepare laptop" })).toBeTruthy();
  });

  it("can't be left while it saves, so a discard never ends in a created task", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = serve({
      create: async () => {
        await held;
        return json({ task: task({ number: 12, title: "Order a bag" }) }, 201);
      },
    });
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "Order a bag" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    await waitFor(() => expect(callsTo(calls, "POST", `${BASE}/tasks`)).toHaveLength(1));
    const cancel = within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.keyDown(within(dialog).getByRole("textbox", { name: "Task title" }), {
      key: "Escape",
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByRole("dialog", { name: "ONB › New task" })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("with Create more, stays open, clears the words, keeps the chips and says what it made", async () => {
    const calls = serve();
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Create more" }));
    expect(localStorage.getItem(CREATE_MORE_KEY)).toBe("1");
    fireEvent.click(within(dialog).getByRole("button", { name: "Priority: No priority" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Urgent" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Assignees: Unassigned" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Li" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Due date: No due date" }));
    fireEvent.change(await screen.findByLabelText("Due date", { exact: true }), {
      target: { value: "2099-12-04" },
    });
    const title = within(dialog).getByRole("textbox", { name: "Task title" });
    fireEvent.change(title, { target: { value: "First" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Description" }), {
      target: { value: "Notes" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));

    expect(await within(dialog).findByText("ONB-11 created.")).toBeTruthy();
    expect((title as HTMLInputElement).value).toBe("");
    expect(
      (within(dialog).getByRole("textbox", { name: "Description" }) as HTMLTextAreaElement).value,
    ).toBe("");
    expect(within(dialog).getByRole("button", { name: "Priority: Urgent" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Status: In Progress" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Assignees: Bo Li" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /^Due date: .*4/ })).toBeTruthy();
    expect(document.activeElement).toBe(title);

    fireEvent.change(title, { target: { value: "Second" } });
    // Cmd+Enter as well as Ctrl+Enter.
    fireEvent.keyDown(title, { key: "Enter", metaKey: true });
    expect(await within(dialog).findByText("ONB-12 created.")).toBeTruthy();
    expect(callsTo(calls, "POST", `${BASE}/tasks`).map((c) => c.body)).toEqual([
      {
        title: "First",
        columnId: "wfc_in_progress",
        description: "Notes",
        priority: "urgent",
        dueDate: "2099-12-04",
        assigneeIds: ["u2"],
        position: "top",
      },
      {
        title: "Second",
        columnId: "wfc_in_progress",
        priority: "urgent",
        dueDate: "2099-12-04",
        assigneeIds: ["u2"],
        position: "top",
      },
    ]);
  });

  it("remembers Create more in this browser", async () => {
    localStorage.setItem(CREATE_MORE_KEY, "1");
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    const box = within(dialog).getByRole("checkbox", { name: "Create more" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(localStorage.getItem(CREATE_MORE_KEY)).toBeNull();
  });

  it("needs a title of at most 300 characters, and keeps what was typed", async () => {
    const calls = serve();
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(await within(dialog).findByText("Give the task a title.")).toBeTruthy();

    const long = "x".repeat(301);
    const title = within(dialog).getByRole("textbox", { name: "Task title" }) as HTMLInputElement;
    fireEvent.change(title, { target: { value: long } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(await within(dialog).findByText("Titles can be up to 300 characters.")).toBeTruthy();
    expect(title.value).toBe(long);
    expect(callsTo(calls, "POST", `${BASE}/tasks`)).toHaveLength(0);
  });

  it("asks before discarding typed text, and just closes without any", async () => {
    serve();
    renderApp("/workspace/eng/p/ONB/board");
    let dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "Half a thought" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    const ask = await screen.findByRole("alertdialog", {
      name: "Discard this task? What you've typed will be lost.",
    });
    fireEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      (within(dialog).getByRole("textbox", { name: "Task title" }) as HTMLInputElement).value,
    ).toBe("Half a thought");

    fireEvent.keyDown(within(dialog).getByRole("textbox", { name: "Task title" }), {
      key: "Escape",
    });
    const again = await screen.findByRole("alertdialog");
    fireEvent.click(within(again).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Nothing typed carries over to the next opening.
    dialog = await openDialog("To Do");
    expect(
      (within(dialog).getByRole("textbox", { name: "Task title" }) as HTMLInputElement).value,
    ).toBe("");
    expect(within(dialog).getByRole("button", { name: "Status: To Do" })).toBeTruthy();
  });

  it("keeps the dialog open with the values and says why when the save fails", async () => {
    serve({
      create: () =>
        json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
    });
    renderApp("/workspace/eng/p/ONB/board");
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Task title" }), {
      target: { value: "Order a bag" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(await within(dialog).findByText("Something went wrong on our side.")).toBeTruthy();
    expect(
      (within(dialog).getByRole("textbox", { name: "Task title" }) as HTMLInputElement).value,
    ).toBe("Order a bag");
    expect(screen.queryByText("Order a bag", { selector: "li *" })).toBeNull();
  });

  it("offers no + to Viewers or in an archived project", async () => {
    serve({ role: "viewer" });
    renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("list", { name: "In Progress" });
    expect(screen.queryByRole("button", { name: /^Add a task to/ })).toBeNull();
  });

  it("offers no + in an archived project", async () => {
    serve({ archived: true });
    renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("list", { name: "To Do" });
    expect(screen.queryByRole("button", { name: /^Add a task to/ })).toBeNull();
  });
});
