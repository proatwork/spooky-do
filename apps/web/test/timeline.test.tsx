/** Feature 004 User Story 2 on the task page: the timeline (FR-012, FR-015). */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDateTime } from "../src/lib/format";
import { TIMELINE_FILTER_KEY } from "../src/lib/timeline";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { changeEntry, commentEntry, page } from "./support/timeline";

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
});

const TIMELINE = "/api/workspaces/eng/tasks/ONB-1/timeline";

function open(handler: (body: unknown, url: URL) => Response) {
  const t = task({ number: 1, title: "Prepare laptop" });
  const calls = mockFetch(
    projectHandlers([t], {
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t, projectArchived: false }),
        [`GET ${TIMELINE}`]: handler,
      },
    }),
  );
  renderApp("/workspace/eng/t/ONB-1");
  return calls;
}

describe("the task timeline", () => {
  it("shows the oldest entry at the top and loads earlier ones on request", async () => {
    const created = changeEntry("task.created");
    const moved = changeEntry("task.moved", { columnId: "wfc_done", fromColumnId: "wfc_todo" });
    const latest = commentEntry({ body: "Latest word", authorId: "u2" });
    const calls = open((_b, url) =>
      url.searchParams.get("cursor") === "older"
        ? json(page([created]))
        : json(page([moved, latest], { nextCursor: "older" })),
    );
    const list = await screen.findByRole("list", { name: "Activity" });
    const items = () => within(list).getAllByRole("listitem");
    expect(items()).toHaveLength(2);
    expect(items()[0]?.textContent).toContain("Ana Pop moved this from To Do to Done");
    expect(items()[1]?.textContent).toContain("Latest word");

    fireEvent.click(screen.getByRole("button", { name: "Show earlier activity" }));
    await waitFor(() => expect(items()).toHaveLength(3));
    expect(items()[0]?.textContent).toContain("Ana Pop created this task");
    expect(screen.queryByRole("button", { name: "Show earlier activity" })).toBeNull();
    expect(callsTo(calls, "GET", TIMELINE).map((c) => c.search)).toEqual(["", "?cursor=older"]);
  });

  it("gives each entry a time with the full date and time", async () => {
    const at = Date.UTC(2026, 11, 4, 15, 5);
    const entry = changeEntry("task.created", {}, { at });
    open(() => json(page([entry])));
    const list = await screen.findByRole("list", { name: "Activity" });
    const time = list.querySelector("time") as HTMLTimeElement;
    expect(time.dateTime).toBe("2026-12-04T15:05:00.000Z");
    // In the person's own time zone and language, with the date and the time.
    expect(time.textContent).toBe(formatDateTime(at));
    expect(time.textContent).toMatch(/2026/);
    expect(time.textContent).toMatch(/\d:\d\d/);
  });

  it("filters to comments only, and remembers the choice in this browser", async () => {
    const calls = open((_b, url) =>
      url.searchParams.get("filter") === "comments"
        ? json(page([commentEntry({ body: "Just talk" })]))
        : json(page([changeEntry("task.created"), commentEntry({ body: "Just talk" })])),
    );
    const group = await screen.findByRole("radiogroup", { name: "Show" });
    fireEvent.click(within(group).getByRole("radio", { name: "Comments only" }));
    await waitFor(() =>
      expect(callsTo(calls, "GET", TIMELINE).some((c) => c.search === "?filter=comments")).toBe(
        true,
      ),
    );
    expect(localStorage.getItem(TIMELINE_FILTER_KEY)).toBe("comments");
    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "Activity" })).getAllByRole("listitem"),
      ).toHaveLength(1),
    );
  });

  it("starts from the remembered filter", async () => {
    localStorage.setItem(TIMELINE_FILTER_KEY, "comments");
    const calls = open(() => json(page([commentEntry({ body: "Hi" })])));
    const group = await screen.findByRole("radiogroup", { name: "Show" });
    expect(
      within(group).getByRole("radio", { name: "Comments only" }).getAttribute("aria-checked"),
    ).toBe("true");
    await waitFor(() =>
      expect(callsTo(calls, "GET", TIMELINE)[0]?.search).toBe("?filter=comments"),
    );
  });

  it("credits changes made outside the app", async () => {
    open(() => json(page([changeEntry("task.updated", { priority: "high" }, { via: "api" })])));
    expect(await screen.findByText("via the API")).toBeTruthy();
  });
});
