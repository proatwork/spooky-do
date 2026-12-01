/** Feature 003 User Story 6 on the client (contracts/live-channel.md "Project hub"). */
import "../src/i18n";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachmentKeys } from "../src/lib/attachments";
import { applyProjectMessage, projectLiveUrl } from "../src/lib/project-live";
import { taskKeys } from "../src/lib/tasks";
import { timelineKeys } from "../src/lib/timeline";
import { callsTo, json, mockFetch, newQueryClient, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { commentEntry, page } from "./support/timeline";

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

  it("refetches the task's timeline, the project's activity and the columns on comment messages", () => {
    const queryClient = newQueryClient();
    const empty = { pages: [], pageParams: [] };
    queryClient.setQueryData(taskKeys.column("eng", "ONB", "wfc_todo"), empty);
    queryClient.setQueryData(timelineKeys.taskFiltered("eng", "ONB-1", "all"), empty);
    queryClient.setQueryData(timelineKeys.projectFiltered("eng", "ONB", "comments"), empty);
    for (const type of ["COMMENT_CREATED", "COMMENT_UPDATED", "COMMENT_DELETED"] as const) {
      for (const key of queryClient.getQueryCache().getAll())
        key.setState({ isInvalidated: false });
      applyProjectMessage(queryClient, "eng", {
        type,
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
        ref: "ONB-1",
        commentId: "c1",
      });
      const invalidated = (k: readonly unknown[]) => queryClient.getQueryState(k)?.isInvalidated;
      expect(invalidated(taskKeys.column("eng", "ONB", "wfc_todo")), type).toBe(true);
      expect(invalidated(timelineKeys.taskFiltered("eng", "ONB-1", "all")), type).toBe(true);
      expect(invalidated(timelineKeys.projectFiltered("eng", "ONB", "comments")), type).toBe(true);
    }
  });

  it("refetches a task's files when someone adds or removes one (feature 008 FR-023)", () => {
    const queryClient = newQueryClient();
    const key = attachmentKeys.task("eng", "ONB-1");
    queryClient.setQueryData(key, { files: [], maxFileBytes: 1, usage: null });
    for (const type of ["ATTACHMENT_ADDED", "ATTACHMENT_REMOVED"] as const) {
      queryClient.getQueryCache().find({ queryKey: key })?.setState({ isInvalidated: false });
      applyProjectMessage(queryClient, "eng", {
        type,
        at: 1,
        projectId: "p1",
        projectKey: "ONB",
        ref: "ONB-1",
        attachmentId: "a1",
      });
      expect(queryClient.getQueryState(key)?.isInvalidated, type).toBe(true);
    }
  });

  it("refetches the open timeline on 003's task messages too", () => {
    const queryClient = newQueryClient();
    queryClient.setQueryData(timelineKeys.taskFiltered("eng", "ONB-1", "all"), {
      pages: [],
      pageParams: [],
    });
    applyProjectMessage(queryClient, "eng", {
      type: "TASK_UPDATED",
      at: 1,
      projectId: "p1",
      projectKey: "ONB",
      ref: "ONB-1",
    });
    expect(
      queryClient.getQueryState(timelineKeys.taskFiltered("eng", "ONB-1", "all"))?.isInvalidated,
    ).toBe(true);
  });

  it("leaves what someone is typing alone when a comment arrives (FR-024)", async () => {
    const t1 = task({ number: 1, title: "Prepare laptop" });
    const entries: unknown[] = [commentEntry({ body: "First", authorId: "u2" })];
    const calls = mockFetch(
      projectHandlers([t1], {
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t1, projectArchived: false }),
          "GET /api/workspaces/eng/tasks/ONB-1/timeline": () => json(page(entries)),
        },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/t/ONB-1");
    const box = (await screen.findByRole("combobox", {
      name: "Add a comment",
    })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Half a thought" } });
    box.focus();
    entries.push(commentEntry({ body: "Arrived live", authorId: "u2" }));
    applyProjectMessage(queryClient, "eng", {
      type: "COMMENT_CREATED",
      at: 1,
      projectId: "p1",
      projectKey: "ONB",
      ref: "ONB-1",
      commentId: "c9",
    });
    expect(await screen.findByText("Arrived live")).toBeTruthy();
    expect(callsTo(calls, "GET", "/api/workspaces/eng/tasks/ONB-1/timeline").length).toBe(2);
    await waitFor(() => expect(box.isConnected).toBe(true));
    expect(screen.getByRole("combobox", { name: "Add a comment" })).toBe(box);
    expect(box.value).toBe("Half a thought");
    expect(document.activeElement).toBe(box);
  });
});
