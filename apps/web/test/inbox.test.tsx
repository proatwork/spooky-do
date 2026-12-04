/** Feature 006 User Story 3: the inbox and the bell (FR-014–FR-020, contracts/ui-contract.md). */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, pageWidthClasses, renderApp } from "./helpers";
import { inboxPage, notification } from "./support/notifications";
import { projectHandlers, task } from "./support/projects";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const INBOX = "GET /api/me/notifications";
const COUNT = "GET /api/me/notifications/unread-count";

function open(items: ReturnType<typeof notification>[], extra = {}, path = "/inbox") {
  const calls = mockFetch(
    projectHandlers([task({ number: 1 })], {
      extra: {
        [INBOX]: (_b, url) =>
          json(
            inboxPage(
              url.searchParams.get("unread") === "1" ? items.filter((i) => !i.readAt) : items,
            ),
          ),
        [COUNT]: () => json({ unreadCount: items.filter((i) => !i.readAt).length }),
        "POST /api/me/notifications/n-read/read": () =>
          json({ notification: { id: "n-read", readAt: 1 }, unreadCount: 1 }),
        "POST /api/me/notifications/read-all": () => json({ unreadCount: 0 }),
        ...extra,
      },
    }),
  );
  renderApp(path);
  return calls;
}

describe("inbox", () => {
  it("groups notifications by task and says who did what", async () => {
    const a = notification({ id: "n1", lastEventAt: 3 });
    const b = notification({
      id: "n2",
      lastEventAt: 9,
      task: { id: "t2", ref: "ONB-2", number: 2, title: "Set up accounts", archived: false },
      events: [
        { ...notification().events[0], reason: "assigned", action: "task.assignees_changed" },
      ],
      excerpt: null,
    });
    open([a, b]);
    const heading = await screen.findByRole("heading", { level: 1, name: "Inbox" });
    expect(pageWidthClasses(heading)).toEqual([]); // feature 017 FR-004
    const groups = await screen.findAllByRole("heading", { level: 2 });
    expect(groups.map((g) => g.textContent)).toEqual([
      expect.stringContaining("Set up accounts"),
      expect.stringContaining("Prepare laptop"),
    ]);
    expect(screen.getByRole("link", { name: "Ana Pop assigned you" })).toBeTruthy();
    const mention = screen.getByRole("link", { name: "Ana Pop mentioned you in a comment" });
    expect(mention.getAttribute("href")).toContain("/workspace/eng/t/ONB-1?highlight=");
    expect(screen.getByText("Can you check this?")).toBeTruthy();
    expect(screen.getByText("Notifications are kept for 30 days.")).toBeTruthy();
  });

  it("marks one read, and all read", async () => {
    const calls = open([
      notification({ id: "n-read", lastEventAt: 9 }),
      notification({ id: "n-other", lastEventAt: 3 }),
    ]);
    const button = (
      await screen.findAllByRole("button", { name: "Mark as read" })
    )[0] as HTMLElement;
    fireEvent.click(button);
    await waitFor(() =>
      expect(callsTo(calls, "POST", "/api/me/notifications/n-read/read")).toHaveLength(1),
    );
    expect(await screen.findByRole("button", { name: "Mark as unread" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() =>
      expect(callsTo(calls, "POST", "/api/me/notifications/read-all")).toHaveLength(1),
    );
  });

  it("filters to unread and remembers the choice", async () => {
    const calls = open([notification({ id: "n-old", readAt: 5 })]);
    fireEvent.click(await screen.findByRole("switch", { name: "Unread only" }));
    expect(await screen.findByText("No unread notifications.")).toBeTruthy();
    expect(localStorage.getItem("ppm.inbox.unreadOnly")).toBe("1");
    expect(
      callsTo(calls, "GET", "/api/me/notifications").some((c) => c.search.includes("unread=1")),
    ).toBe(true);
  });

  it("shows the empty state", async () => {
    open([]);
    expect(await screen.findByText(/You're all caught up/)).toBeTruthy();
  });

  it("shows a deleted comment as deleted", async () => {
    const n = notification({ excerpt: null });
    n.events[0] = { ...n.events[0], commentDeleted: true } as (typeof n.events)[number];
    open([n]);
    expect(await screen.findByText("Comment deleted")).toBeTruthy();
  });

  it("names the workspace when the person is in several", async () => {
    mockFetch(
      projectHandlers([], {
        extra: {
          [INBOX]: () => json(inboxPage([notification()], { multipleWorkspaces: true })),
          [COUNT]: () => json({ unreadCount: 1 }),
        },
      }),
    );
    renderApp("/inbox");
    expect(await screen.findByText("Engineering · Onboarding")).toBeTruthy();
  });
});

describe("review fixes", () => {
  it("links to the entry the server names, and lists capped events with the rest counted", async () => {
    const base = notification();
    const event = base.events[0] as (typeof base.events)[number];
    const n = notification({
      id: "n-merged",
      kind: "update",
      eventCount: 22,
      moreEvents: 2,
      events: Array.from({ length: 20 }, (_, i) => ({
        ...event,
        changeEventId: `edit${i}`,
        reason: "comment" as const,
        target: { eventId: "created1", sequence: 3 },
      })),
    });
    open([n]);
    const link = await screen.findByRole("link", { name: "Ana Pop made 22 changes" });
    expect(link.getAttribute("href")).toContain("highlight=created1");
    expect(link.getAttribute("href")).toContain("through=3");
    fireEvent.click(screen.getByRole("button", { name: "Show 20 changes" }));
    expect(screen.getByText("and 2 more")).toBeTruthy();
  });

  it("keeps Mark all as read focusable at zero and says the count in a status region", async () => {
    open([notification({ id: "n-read" })]);
    const status = await screen.findByText("1 unread");
    expect(status.getAttribute("role")).toBe("status");
    const all = screen.getByRole("button", { name: "Mark all as read" });
    fireEvent.click(all);
    await waitFor(() => expect(all.getAttribute("aria-disabled")).toBe("true"));
    expect((all as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("bell", () => {
  it("states the unread count and links to the inbox", async () => {
    open([notification(), notification()], {}, "/workspace/eng");
    const bell = await screen.findByRole("link", { name: "Notifications, 2 unread" });
    expect(bell.getAttribute("href")).toBe("/inbox");
    expect(within(bell).getByText("2")).toBeTruthy();
  });

  it("has no count when nothing is unread", async () => {
    open([], {}, "/workspace/eng");
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy();
  });
});
