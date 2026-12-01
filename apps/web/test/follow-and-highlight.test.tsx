/** Feature 006: the Follow button (FR-002) and deep links into the timeline (FR-016, research R7). */
import "../src/i18n";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { changeEntry, PEOPLE } from "./support/timeline";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const TASK = "/api/workspaces/eng/tasks/ONB-1";

function open(
  _path: string,
  {
    following = false,
    timeline = { items: [] as unknown[], nextCursor: null, people: PEOPLE, tasks: {} },
    followStatus = 200,
  } = {},
) {
  const t = task({ number: 1 });
  return mockFetch(
    projectHandlers([t], {
      extra: {
        [`GET ${TASK}`]: () => json({ task: t, projectArchived: false, following }),
        [`GET ${TASK}/timeline`]: () => json(timeline),
        [`PUT ${TASK}/follow`]: () =>
          followStatus === 200
            ? json({ following: true })
            : json({ code: "UNKNOWN", message: "x" }, 500),
        [`DELETE ${TASK}/follow`]: () => json({ following: false }),
      },
    }),
  );
}

describe("follow button", () => {
  it("follows and unfollows, saying what unfollowing means", async () => {
    const calls = open("/workspace/eng/t/ONB-1");
    renderApp("/workspace/eng/t/ONB-1");
    const follow = await screen.findByRole("button", { name: "Follow" });
    expect(follow.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(follow);
    const following = await screen.findByRole("button", { name: "Following" });
    expect(following.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(callsTo(calls, "PUT", `${TASK}/follow`)).toHaveLength(1));
    fireEvent.click(following);
    expect(
      await screen.findByText(
        "You won't hear about this task unless someone mentions or assigns you.",
      ),
    ).toHaveProperty("role", "status");
    expect(callsTo(calls, "DELETE", `${TASK}/follow`)).toHaveLength(1);
  });

  it("goes back and says so when saving fails", async () => {
    open("/workspace/eng/t/ONB-1", { followStatus: 500 });
    renderApp("/workspace/eng/t/ONB-1");
    fireEvent.click(await screen.findByRole("button", { name: "Follow" }));
    const alert = await screen.findByText(
      "We couldn't save that. Check your connection and try again.",
    );
    expect(alert.getAttribute("role")).toBe("alert");
    expect(screen.getByRole("button", { name: "Follow" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });
});

describe("deep links", () => {
  it("loads the timeline down to the linked change and highlights it", async () => {
    const entry = changeEntry("task.moved", { columnId: "wfc_doing" }, { id: "ce42", sequence: 7 });
    const calls = open("/workspace/eng/t/ONB-1", {
      timeline: { items: [entry], nextCursor: null, people: PEOPLE, tasks: {} },
    });
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    renderApp("/workspace/eng/t/ONB-1?highlight=ce42&through=7");
    await waitFor(() => expect(document.getElementById("timeline-entry-ce42")).not.toBeNull());
    const li = document.getElementById("timeline-entry-ce42") as HTMLElement;
    await waitFor(() => expect(li.className).toContain("outline-accent"));
    expect(scrolled).toHaveBeenCalled();
    const timelineCalls = callsTo(calls, "GET", `${TASK}/timeline`);
    expect(timelineCalls.some((c) => c.search.includes("through=7"))).toBe(true);
  });

  it("keeps the loaded list and the All filter when the highlight goes", async () => {
    localStorage.setItem("ppm.timeline.filter", "comments");
    const entry = changeEntry("task.moved", { columnId: "wfc_doing" }, { id: "ce43", sequence: 8 });
    const calls = open("/workspace/eng/t/ONB-1", {
      timeline: { items: [entry], nextCursor: null, people: PEOPLE, tasks: {} },
    });
    Element.prototype.scrollIntoView = vi.fn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { router } = renderApp("/workspace/eng/t/ONB-1?highlight=ce43&through=8");
    await waitFor(() => expect(document.getElementById("timeline-entry-ce43")).not.toBeNull());
    await vi.advanceTimersByTimeAsync(2_500);
    await waitFor(() => expect(router.state.location.search).toEqual({ through: 8 }));
    vi.useRealTimers();
    expect(document.getElementById("timeline-entry-ce43")).not.toBeNull();
    expect(screen.getByRole("radio", { name: "All activity" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    // Every timeline read was the linked one: nothing refetched without `through`.
    expect(
      callsTo(calls, "GET", `${TASK}/timeline`).every((c) => c.search.includes("through=8")),
    ).toBe(true);
  });
});
