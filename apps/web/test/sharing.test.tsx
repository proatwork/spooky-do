/**
 * Feature 014 (sharing): the task's copy actions (User Story 1), Project settings → Public link and
 * the "Public" badge (User Story 3), and the public pages for people without an account.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPublicPath } from "../src/lib/guards";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { PROJECT, projectHandlers, task } from "./support/projects";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const ORIGIN = window.location.origin;

describe("copying a task out of the app (User Story 1)", () => {
  const t = task({
    number: 12,
    title: "Fix login: Café menu (iOS)!",
    priority: "high",
    dueDate: "2026-12-05",
    description: "Steps to reproduce",
    progress: { done: 2, total: 5 },
    assignees: [{ userId: "u1", name: "Ana Pop", image: null, inWorkspace: true }],
  });

  function open(role = "viewer") {
    mockFetch(
      projectHandlers([t], {
        role,
        extra: {
          [`GET /api/workspaces/eng/tasks/${t.ref}`]: () =>
            json({ task: t, projectArchived: false, following: false }),
          "GET /api/workspaces/eng/projects/ONB/tasks": () => json({ items: [], nextCursor: null }),
          "GET /api/workspaces/eng/labels": () => json({ labels: [] }),
        },
      }),
    );
    renderApp(`/workspace/eng/t/${t.ref}`);
  }

  async function choose(item: string) {
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
  }

  it("offers the three copy actions to a Viewer, without Archive or Move", async () => {
    open("viewer");
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    for (const item of ["Copy link", "Copy as Markdown", "Copy branch name"]) {
      expect(await screen.findByRole("menuitem", { name: item })).toBeTruthy();
    }
    expect(screen.queryByRole("menuitem", { name: "Move to parent…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });

  it("copies the branch name and says so", async () => {
    open();
    await choose("Copy branch name");
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("onb-12-fix-login-cafe-menu-ios"));
    expect(await screen.findByText("Branch name copied")).toHaveProperty("role", "status");
  });

  it("copies the task's link", async () => {
    open();
    await choose("Copy link");
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${ORIGIN}/workspace/eng/t/ONB-12`));
    expect(await screen.findByText("Link copied")).toBeTruthy();
  });

  it("copies the task as Markdown: link, properties, progress and description", async () => {
    open("member");
    await choose("Copy as Markdown");
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]?.[0]).toBe(
      [
        `[ONB-12 Fix login: Café menu (iOS)!](${ORIGIN}/workspace/eng/t/ONB-12)`,
        "",
        "**Status:** To Do · **Priority:** High · **Due:** 2026-12-05 · **Assignees:** Ana Pop",
        "",
        "Subtasks: 2 of 5 done",
        "",
        "Steps to reproduce",
        "",
      ].join("\n"),
    );
    expect(await screen.findByText("Markdown copied")).toBeTruthy();
  });

  it("waits for the label names before copying as Markdown", async () => {
    mockFetch(
      projectHandlers([t], {
        extra: {
          [`GET /api/workspaces/eng/tasks/${t.ref}`]: () =>
            json({ task: t, projectArchived: false, following: false }),
          "GET /api/workspaces/eng/labels": () => new Promise<Response>(() => {}),
        },
      }),
    );
    renderApp(`/workspace/eng/t/${t.ref}`);
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    const item = await screen.findByRole("menuitem", { name: "Copy as Markdown" });
    expect(item.getAttribute("aria-disabled")).toBe("true");
  });

  it("says when the browser blocks the clipboard", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    open();
    await choose("Copy link");
    expect(
      await screen.findByText("Couldn't copy. Your browser blocked the clipboard."),
    ).toBeTruthy();
  });
});

describe("Project settings → Public link (User Story 3)", () => {
  const LINK = "/api/workspaces/eng/projects/ONB/public-link";
  const URL_ON = "https://pm.acme.test/share/tok123";

  function settings(role: string, enabled: boolean, extra: Handlers = {}) {
    let on = enabled;
    const calls = mockFetch(
      projectHandlers([], {
        role,
        extra: {
          "GET /api/workspaces/eng/projects/ONB": () =>
            json({
              project: { ...PROJECT, publicLink: on },
              columns: [],
              movingColumns: [],
              template: { id: "wft_starter", name: "Starter", scope: "company" },
              taskCount: 0,
            }),
          [`GET ${LINK}`]: () =>
            json(
              on
                ? { enabled: true, url: URL_ON, enabledAt: 1 }
                : { enabled: false, url: null, enabledAt: null },
            ),
          [`PUT ${LINK}`]: () => {
            on = true;
            return json({ enabled: true, url: URL_ON, enabledAt: 2 });
          },
          [`DELETE ${LINK}`]: () => {
            on = false;
            return json({ enabled: false, url: null, enabledAt: null });
          },
          ...extra,
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    return calls;
  }

  it("is off until an Admin turns it on after a confirmation; then shows the link and the badge", async () => {
    const calls = settings("admin", false);
    expect(
      await screen.findByText(
        "Public link is off. Turn it on to let anyone with the link see this project's tasks, without signing in.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Public")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Turn on public link" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Anyone with the link will see this project's tasks, their descriptions and labels, without signing in. People's names and comments stay private.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "PUT", LINK)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn on public link" }));
    expect(await screen.findByDisplayValue(URL_ON)).toBeTruthy();
    expect(callsTo(calls, "PUT", LINK)).toHaveLength(1);
    expect(await screen.findByText("Public")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(URL_ON));
  });

  it("turns off after saying the link stops at once", async () => {
    const calls = settings("admin", true);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off public link" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("The link stops working at once.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn off public link" }));
    await waitFor(() => expect(callsTo(calls, "DELETE", LINK)).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Turn on public link" })).toBeTruthy();
  });

  it("shows Members the link and the badge, but nothing to change", async () => {
    settings("member", true);
    expect(await screen.findByDisplayValue(URL_ON)).toBeTruthy();
    expect(screen.getByText("Only workspace admins can change the public link.")).toBeTruthy();
    expect(screen.getByText("Public")).toBeTruthy();
    for (const name of ["Turn off public link", "Create a new link", "Turn on public link"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});

describe("the public pages", () => {
  const TOKEN = "tok123";
  const VIEW = {
    appName: "Acme PM",
    project: { key: "WEB", name: "Website", description: "The **new** site" },
    columns: [
      {
        id: "c1",
        name: "To Do",
        category: "todo",
        color: "neutral",
        icon: "circle",
        taskCount: 51,
      },
      { id: "c2", name: "Done", category: "done", color: "green", icon: "check", taskCount: 0 },
    ],
  };
  const publicTask = (n: number) => ({
    ref: `WEB-${n}`,
    number: n,
    title: `Page ${n}`,
    columnId: "c1",
    statusCategory: "todo",
    priority: "none",
    dueDate: null,
    progress: { done: 0, total: 0 },
    labels: [{ name: "Design", color: "blue" }],
  });

  function open(path: string, handlers: Handlers) {
    const calls = mockFetch({
      "GET /api/setup/status": () => json({ state: "claimed" }),
      "GET /api/auth/get-session": () => json(null),
      ...handlers,
    });
    const app = renderApp(path);
    return { calls, ...app };
  }

  it("is open without signing in", () => {
    expect(isPublicPath(`/share/${TOKEN}`)).toBe(true);
    expect(isPublicPath(`/share/${TOKEN}/t/WEB-1`)).toBe(true);
  });

  it("shows the project, its statuses with tasks, and Show more", async () => {
    const { calls, router } = open(`/share/${TOKEN}`, {
      [`GET /api/share/${TOKEN}`]: () => json(VIEW),
      [`GET /api/share/${TOKEN}/columns/c1/tasks`]: (_, url) =>
        url.searchParams.get("cursor")
          ? json({ items: [publicTask(51)], nextCursor: null })
          : json({
              items: Array.from({ length: 50 }, (_, i) => publicTask(i + 1)),
              nextCursor: "next",
              total: 51,
            }),
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Website" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/share/${TOKEN}`);
    expect(screen.getByText("Shared read-only from Acme PM.")).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Page 1" })).toHaveProperty(
      "pathname",
      `/share/${TOKEN}/t/WEB-1`,
    );
    // A status with no tasks isn't listed.
    expect(screen.queryByRole("heading", { name: /Done/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Page 51" })).toBeTruthy();
    expect(callsTo(calls, "GET", `/api/share/${TOKEN}/columns/c2/tasks`)).toHaveLength(0);
    // Nothing signed-in is ever asked for.
    expect(calls.some((c) => c.path.startsWith("/api/workspaces") || c.path === "/api/me")).toBe(
      false,
    );
  });

  it("says when a project has no tasks", async () => {
    open(`/share/${TOKEN}`, {
      [`GET /api/share/${TOKEN}`]: () =>
        json({ ...VIEW, columns: VIEW.columns.map((c) => ({ ...c, taskCount: 0 })) }),
    });
    expect(await screen.findByText("No tasks yet.")).toBeTruthy();
  });

  it("shows one neutral sentence for a link that doesn't work", async () => {
    open(`/share/${TOKEN}`, {});
    expect(
      await screen.findByText(
        "This link doesn't work. It may have been turned off or replaced. Ask the person who shared it for a new one.",
      ),
    ).toBeTruthy();
  });

  it("shows a task with its status, description, parent and subtasks", async () => {
    open(`/share/${TOKEN}/t/WEB-2`, {
      [`GET /api/share/${TOKEN}`]: () => json(VIEW),
      [`GET /api/share/${TOKEN}/tasks/WEB-2`]: () =>
        json({
          task: {
            ...publicTask(2),
            priority: "high",
            description: "Ask @… about the *copy*.",
            parent: { ref: "WEB-1", title: "Page 1" },
            subtasks: [publicTask(3)],
            moreSubtasks: 4,
          },
        }),
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Page 2" })).toBeTruthy();
    expect(screen.getByText("To Do")).toBeTruthy();
    expect(screen.getByText("High")).toBeTruthy();
    expect(screen.getByText("copy").tagName).toBe("EM");
    expect(screen.getByRole("link", { name: /Page 1/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Page 3" })).toBeTruthy();
    expect(screen.getByText("and 4 more")).toBeTruthy();
    expect(screen.getByRole("link", { name: /All tasks/ })).toBeTruthy();
  });

  it("says when the task isn't in the shared project", async () => {
    open(`/share/${TOKEN}/t/WEB-99`, {
      [`GET /api/share/${TOKEN}`]: () => json(VIEW),
      [`GET /api/share/${TOKEN}/tasks/WEB-99`]: () =>
        json({ code: "NOT_FOUND", message: "Not found", details: { reason: "task" } }, 404),
    });
    expect(await screen.findByText("This task isn't in the shared project.")).toBeTruthy();
  });
});
