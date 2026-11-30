/**
 * Feature 005 research R5, R14 and FR-003: the status, priority, assignee and due-date editors, as
 * chips in the drawer and as the full page's Properties panel. Each opens in one click, saves on
 * choice, updates the card, and goes back with feature 003's message when the save fails.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Call, callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const laptop = task({ number: 1, title: "Prepare laptop" });
const FAILED = { code: "INTERNAL_ERROR", message: "Something went wrong on our side." };
const TASK = "/api/workspaces/eng/tasks/ONB-1";

type Layout = "chips" | "panel";

function open(
  layout: Layout,
  extra: Record<string, (body: unknown) => Response | Promise<Response>> = {},
  t = laptop,
): { calls: Call[]; container: () => Promise<HTMLElement>; queryClient: unknown } {
  const calls = mockFetch(
    projectHandlers([t], {
      extra: {
        [`GET ${TASK}`]: () => json({ task: t, projectArchived: false }),
        "GET /api/workspaces/eng/projects/ONB/tasks": () => json({ items: [], nextCursor: null }),
        ...extra,
      },
    }),
  );
  const { queryClient } = renderApp(
    layout === "chips" ? "/workspace/eng/p/ONB/board?task=ONB-1" : "/workspace/eng/t/ONB-1",
  );
  const container = async () =>
    layout === "chips"
      ? screen.findByRole("dialog", { name: t.title })
      : screen.findByRole("region", { name: "Properties" });
  return { calls, container, queryClient };
}

describe.each<Layout>(["chips", "panel"])("task properties as %s", (layout) => {
  it("names each editor by its label and value", async () => {
    const { container } = open(layout);
    const box = await container();
    for (const name of [
      "Status: To Do",
      "Priority: No priority",
      "Assignees: Unassigned",
      "Due date: No due date",
    ]) {
      expect(await within(box).findByRole("button", { name })).toBeTruthy();
    }
  });

  it("changes the status in one click and saves it", async () => {
    const moved = { ...laptop, columnId: "wfc_in_progress", statusCategory: "in_progress" };
    let current = laptop;
    const { calls, container } = open(layout, {
      [`GET ${TASK}`]: () => json({ task: current, projectArchived: false }),
      [`POST ${TASK}/move`]: () => {
        current = moved;
        return json({ task: moved });
      },
    });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Status: To Do" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "In Progress" }));
    expect(await within(box).findByRole("button", { name: "Status: In Progress" })).toBeTruthy();
    await waitFor(() =>
      expect(callsTo(calls, "POST", `${TASK}/move`)[0]?.body).toEqual({
        columnId: "wfc_in_progress",
      }),
    );
  });

  it("changes the priority, and puts it back with 003's message when the save fails", async () => {
    const { calls, container } = open(layout, { [`PATCH ${TASK}`]: () => json(FAILED, 500) });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Priority: No priority" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "High" }));
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(within(box).getByRole("button", { name: "Priority: No priority" })).toBeTruthy();
    expect(callsTo(calls, "PATCH", TASK)[0]?.body).toEqual({ priority: "high" });
  });

  it("assigns someone from the people picker", async () => {
    const { calls, container } = open(layout, {
      [`PUT ${TASK}/assignees`]: (body) =>
        json({
          task: {
            ...laptop,
            assignees: (body as { userIds: string[] }).userIds.map((userId) => ({
              userId,
              name: "Bo Li",
              image: null,
              inWorkspace: true,
            })),
          },
        }),
    });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Assignees: Unassigned" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Li" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", `${TASK}/assignees`)[0]?.body).toEqual({ userIds: ["u2"] }),
    );
    expect(await within(box).findByRole("button", { name: "Assignees: Bo Li" })).toBeTruthy();
  });

  it("leaves plugins' members out of the people picker", async () => {
    const { container } = open(layout, {
      "GET /api/workspaces/eng/members": () =>
        json([
          {
            userId: "u1",
            name: "Ana Pop",
            email: "ana@example.com",
            image: null,
            position: null,
            role: "member",
            robot: false,
          },
          {
            userId: "r1",
            name: "Sample",
            email: "r1@robots.invalid",
            image: null,
            position: null,
            role: "member",
            robot: true,
          },
        ]),
    });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Assignees: Unassigned" }));
    expect(await screen.findByRole("option", { name: "Ana Pop" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Sample" })).toBeNull();
  });

  it("sets and clears the due date", async () => {
    const { calls, container } = open(layout, {
      [`PATCH ${TASK}`]: (body) => json({ task: { ...laptop, ...(body as object) } }),
    });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Due date: No due date" }));
    fireEvent.change(await screen.findByLabelText("Due date"), {
      target: { value: "2099-12-04" },
    });
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", TASK)[0]?.body).toEqual({ dueDate: "2099-12-04" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Clear the due date" }));
    await waitFor(() => expect(callsTo(calls, "PATCH", TASK)[1]?.body).toEqual({ dueDate: null }));
    expect(await within(box).findByRole("button", { name: "Due date: No due date" })).toBeTruthy();
  });

  it.each([
    ["the status", `POST ${TASK}/move`, "Status: To Do", "menuitemradio", "Done"],
    ["the assignees", `PUT ${TASK}/assignees`, "Assignees: Unassigned", "option", "Bo Li"],
  ])("puts %s back with 003's message when the save fails", async (_, route, chip, role, pick) => {
    const { container } = open(layout, { [route]: () => json(FAILED, 500) });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: chip }));
    fireEvent.click(await screen.findByRole(role as "option", { name: pick }));
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    await waitFor(() => expect(within(box).getByRole("button", { name: chip })).toBeTruthy());
  });

  it("puts the due date back with 003's message when the save fails", async () => {
    const { container } = open(layout, { [`PATCH ${TASK}`]: () => json(FAILED, 500) });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Due date: No due date" }));
    fireEvent.change(await screen.findByLabelText("Due date", { exact: true }), {
      target: { value: "2099-12-04" },
    });
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    await waitFor(() =>
      expect(within(box).getByRole("button", { name: "Due date: No due date" })).toBeTruthy(),
    );
  });

  it("asks before moving a parent with open subtasks to a done column", async () => {
    const parent = { ...laptop, progress: { done: 0, total: 2 } };
    const { calls, container } = open(layout, {}, parent);
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Status: To Do" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));
    expect(
      await screen.findByText(
        "Prepare laptop still has 2 open subtasks. Move it to Done anyway? The subtasks stay as they are.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", `${TASK}/move`)).toHaveLength(0);
  });
});

describe("chips in the drawer", () => {
  it("update the card behind the drawer at once", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { container } = open("chips", {
      [`PATCH ${TASK}`]: async (body) => {
        await held;
        return json({ task: { ...laptop, ...(body as object) } });
      },
    });
    const box = await container();
    fireEvent.click(await within(box).findByRole("button", { name: "Priority: No priority" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Urgent" }));
    const column = screen.getByRole("list", { name: "To Do" });
    // Before the server has answered.
    expect(await within(column).findByRole("img", { name: "Urgent priority" })).toBeTruthy();
    release();
  });
});
