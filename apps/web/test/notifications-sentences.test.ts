/** Feature 006 spec Communication: every notification reads as a plain sentence. */
import { describe, expect, it } from "vitest";
import { i18next } from "../src/i18n";
import {
  describeNotification,
  eventSentence,
  type InboxEvent,
  relativeTime,
} from "../src/lib/notifications";
import type { SentenceContext } from "../src/lib/timeline";
import { notification } from "./support/notifications";
import { PEOPLE } from "./support/timeline";

const ctx: SentenceContext = {
  people: PEOPLE,
  tasks: {},
  columns: [
    { id: "wfc_todo", name: "To Do" },
    { id: "wfc_doing", name: "In Progress" },
  ],
  t: i18next.t,
  language: "en",
};

const ev = (reason: string, action: string, changes: Record<string, unknown> = {}, extra = {}) =>
  ({
    changeEventId: `x-${reason}`,
    sequence: 1,
    reason: reason as "mention",
    at: 1,
    action,
    actorId: "u1",
    via: "app" as const,
    changes,
    ...extra,
  }) as InboxEvent;

describe("notification sentences", () => {
  it("words every reason", () => {
    expect(eventSentence(ev("mention", "comment.created"), ctx)).toBe(
      "Ana Pop mentioned you in a comment",
    );
    expect(eventSentence(ev("assigned", "task.assignees_changed"), ctx)).toBe(
      "Ana Pop assigned you",
    );
    expect(eventSentence(ev("unassigned", "task.assignees_changed"), ctx)).toBe(
      "Ana Pop unassigned you",
    );
    expect(eventSentence(ev("comment", "comment.created"), ctx)).toBe("Ana Pop commented");
    expect(
      eventSentence(
        ev("status", "task.moved", { columnId: "wfc_doing", fromColumnId: "wfc_todo" }),
        ctx,
      ),
    ).toBe("Ana Pop moved this from To Do to In Progress");
    const both = { priority: "high", dueDate: "2026-12-24" };
    expect(eventSentence(ev("priority", "task.updated", both), ctx)).toBe(
      "Ana Pop set the priority to High",
    );
    expect(eventSentence(ev("due_date", "task.updated", both), ctx)).toMatch(
      /^Ana Pop set the due date to /,
    );
    expect(eventSentence(ev("due_date", "task.updated", { dueDate: null }), ctx)).toBe(
      "Ana Pop cleared the due date",
    );
    expect(eventSentence(ev("archived", "task.archived"), ctx)).toBe("Ana Pop archived this task");
    expect(eventSentence(ev("restored", "task.restored"), ctx)).toBe("Ana Pop restored this task");
  });

  it("summarises merged notifications", () => {
    const twoMentions = notification({
      eventCount: 2,
      events: [ev("mention", "comment.created"), ev("mention", "comment.created")],
    });
    expect(describeNotification(twoMentions, ctx).summary).toBe("Ana Pop mentioned you 2 times");
    const flip = notification({
      eventCount: 2,
      events: [
        ev("assigned", "task.assignees_changed"),
        ev("unassigned", "task.assignees_changed"),
      ],
    });
    expect(describeNotification(flip, ctx).summary).toBe(
      "Ana Pop assigned you and then unassigned you",
    );
    const updates = notification({
      kind: "update",
      eventCount: 4,
      actorIds: ["u1", "u2"],
      events: [
        ev("comment", "comment.created"),
        ev("status", "task.moved", { columnId: "wfc_doing" }),
      ],
    });
    const text = describeNotification(updates, ctx);
    expect(text.summary).toBe("Ana Pop and 1 other made 4 changes");
    expect(text.details).toEqual(["Ana Pop commented", "Ana Pop moved this to In Progress"]);
    const solo = notification({
      kind: "update",
      eventCount: 3,
      events: [ev("comment", "comment.created")],
    });
    expect(describeNotification(solo, ctx).summary).toBe("Ana Pop made 3 changes");
    const many = notification({ kind: "update", eventCount: 5, actorIds: ["u1", "u2", "u3"] });
    expect(describeNotification(many, ctx).summary).toBe("Ana Pop and 2 others made 5 changes");
  });

  it("says when a change came from outside the app", () => {
    const viaApi = notification({ events: [ev("mention", "comment.created", {}, { via: "api" })] });
    expect(describeNotification(viaApi, ctx).via).toBe("via the API");
    expect(describeNotification(notification(), ctx).via).toBeNull();
  });

  it("formats relative times", () => {
    const now = Date.UTC(2026, 10, 28, 12);
    expect(relativeTime(now - 5 * 60_000, now, "en")).toBe("5 min. ago");
    expect(relativeTime(now - 2 * 86_400_000, now, "en")).toBe("2 days ago");
    // A client clock behind the server's never says "in …".
    expect(relativeTime(now + 4_000, now, "en")).toBe("now");
  });
});
