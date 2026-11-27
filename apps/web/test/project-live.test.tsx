/** Feature 003 User Story 6 on the client (contracts/live-channel.md "Project hub"). */
import "../src/i18n";
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyProjectMessage, projectLiveUrl } from "../src/lib/project-live";
import { taskKeys } from "../src/lib/tasks";
import { json, mockFetch, newQueryClient, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project live messages", () => {
  it("connects to the project's hub over ws or wss", () => {
    expect(projectLiveUrl("https://ppm.example", "eng", "p1")).toBe(
      "wss://ppm.example/ws/project/eng/p1",
    );
    expect(projectLiveUrl("http://localhost:8788", "eng", "p1")).toBe(
      "ws://localhost:8788/ws/project/eng/p1",
    );
  });

  it("refetches the project's tasks and the task the message names", () => {
    const queryClient = newQueryClient();
    queryClient.setQueryData(taskKeys.column("eng", "ONB", "wfc_todo"), {
      pages: [],
      pageParams: [],
    });
    queryClient.setQueryData(taskKeys.one("eng", "ONB-1"), { task: task({ number: 1 }) });
    applyProjectMessage(queryClient, "eng", {
      type: "TASK_MOVED",
      at: 1,
      projectId: "p1",
      projectKey: "ONB",
      ref: "ONB-1",
    });
    expect(
      queryClient.getQueryState(taskKeys.column("eng", "ONB", "wfc_todo"))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(taskKeys.one("eng", "ONB-1"))?.isInvalidated).toBe(true);
  });

  it("tells someone with the task open who archived it, and the detail turns read-only", async () => {
    const archived = task({ number: 1, title: "Prepare laptop", archivedAt: 5, archivedBy: "u2" });
    mockFetch(
      projectHandlers([archived], {
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-1": () =>
            json({ task: archived, projectArchived: false }),
        },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/t/ONB-1");
    await screen.findByRole("heading", { level: 1, name: "Prepare laptop" });
    applyProjectMessage(queryClient, "eng", {
      type: "TASK_ARCHIVED",
      at: 1,
      projectId: "p1",
      projectKey: "ONB",
      ref: "ONB-1",
      byName: "Bo Li",
    });
    expect(await screen.findByText("Bo Li archived this task.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Title" })).toBeNull();
  });

  it("tells someone with a subtask open when its parent is archived", async () => {
    const sub = task({
      number: 2,
      title: "Order hardware",
      parentId: "t1",
      depth: 2,
      ancestors: [{ id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop" }],
      archivedAt: 5,
      archivedBy: "u2",
    });
    mockFetch(
      projectHandlers([sub], {
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-2": () => json({ task: sub, projectArchived: false }),
        },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/t/ONB-2");
    await screen.findByRole("heading", { level: 1, name: "Order hardware" });
    applyProjectMessage(queryClient, "eng", {
      type: "TASK_ARCHIVED",
      at: 1,
      projectId: "p1",
      projectKey: "ONB",
      ref: "ONB-1",
      byName: "Bo Li",
    });
    expect(await screen.findByText("Bo Li archived this task.")).toBeTruthy();
  });
});
