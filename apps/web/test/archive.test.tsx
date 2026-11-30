/** Feature 003 User Story 5 in the web app (FR-005, FR-025, FR-026). */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { PROJECT, PROJECT_TEMPLATE, projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("archiving a task", () => {
  it("says how many subtasks go with it before archiving", async () => {
    const parent = task({ number: 1, title: "Prepare laptop", progress: { done: 0, total: 2 } });
    const calls = mockFetch(
      projectHandlers([parent], {
        extra: {
          "POST /api/workspaces/eng/tasks/ONB-1/archive": () => json({ archivedCount: 3 }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    fireEvent.click(await screen.findByRole("button", { name: /Task actions$/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Archive Prepare laptop and its 2 subtasks? You can restore them from the project's archive.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/archive")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-1/archive")).toHaveLength(1),
    );
  });
});

describe("the project's archive", () => {
  const archived = task({
    number: 2,
    title: "Old task",
    archivedAt: 1_700_000_000_000,
    archivedBy: "u1",
  });

  function archive(restore: () => Response, role = "member") {
    return mockFetch(
      projectHandlers([], {
        role,
        extra: {
          "GET /api/workspaces/eng/projects/ONB/archive": () =>
            json({
              items: [{ task: archived, archivedByName: "Ana Pop", archivedSubtaskCount: 1 }],
              nextCursor: null,
            }),
          "POST /api/workspaces/eng/tasks/ONB-2/restore": restore,
        },
      }),
    );
  }

  it("lists who archived what, and restores it", async () => {
    const calls = archive(() => json({ restoredCount: 2 }));
    renderApp("/workspace/eng/p/ONB/archive");
    expect(await screen.findByText(/Archived by Ana Pop on/)).toBeTruthy();
    expect(screen.getByText(/With 1 subtask/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/tasks/ONB-2/restore")).toHaveLength(1),
    );
  });

  it("says to restore the parent first when the server refuses", async () => {
    archive(() =>
      json(
        {
          code: "PARENT_ARCHIVED",
          message: "Restore ONB-1 first; this task was archived with it.",
          details: { parentRef: "ONB-1" },
        },
        409,
      ),
    );
    renderApp("/workspace/eng/p/ONB/archive");
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    expect(
      await screen.findByText("Restore ONB-1 first; this task was archived with it."),
    ).toBeTruthy();
  });

  it("offers no restore to Viewers", async () => {
    archive(() => json({ restoredCount: 1 }), "viewer");
    renderApp("/workspace/eng/p/ONB/archive");
    expect(await screen.findByText(/Archived by Ana Pop/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });
});

describe("archiving a project", () => {
  it("is offered to workspace admins only, with the task count", async () => {
    const calls = mockFetch(
      projectHandlers([], {
        role: "admin",
        extra: {
          "GET /api/workspaces/eng/projects/ONB": () =>
            json({
              project: PROJECT,
              columns: [],
              movingColumns: [],
              template: PROJECT_TEMPLATE,
              taskCount: 4,
            }),
          "POST /api/workspaces/eng/projects/ONB/archive": () =>
            json({ project: { ...PROJECT, archivedAt: 1 }, taskCount: 4 }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    fireEvent.click(await screen.findByRole("button", { name: "Archive project" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Archive Onboarding? Its 4 tasks become read-only and it leaves the project list. You can restore it later.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive project" }));
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/projects/ONB/archive")).toHaveLength(1),
    );
  });

  it("isn't offered to Members", async () => {
    mockFetch(projectHandlers([]));
    renderApp("/workspace/eng/p/ONB/settings");
    expect(await screen.findByText("Show subtasks on the board")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Archive project" })).toBeNull();
  });
});
