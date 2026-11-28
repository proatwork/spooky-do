/** Feature 006 web fixtures: notifications as `GET /api/me/notifications` returns them. */
import { PEOPLE } from "./timeline";

let seq = 0;

export function notification(overrides: Record<string, unknown> = {}) {
  seq++;
  const at = Date.UTC(2026, 10, 28, 9, 0) + seq * 60_000;
  return {
    id: `n${seq}`,
    kind: "direct" as const,
    readAt: null as number | null,
    firstEventAt: at,
    lastEventAt: at,
    eventCount: 1,
    actorIds: ["u1"],
    events: [
      {
        changeEventId: `ce${seq}`,
        sequence: seq + 10,
        target: { eventId: `ce${seq}`, sequence: seq + 10 },
        reason: "mention" as const,
        at,
        action: "comment.created",
        actorId: "u1",
        via: "app" as const,
        changes: { commentId: `c${seq}`, mentionIds: ["me"] },
      },
    ],
    moreEvents: 0,
    excerpt: "Can you check this?" as string | null,
    task: { id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop", archived: false },
    project: { key: "ONB", name: "Onboarding" },
    workspace: { id: "eng", name: "Engineering" },
    ...overrides,
  };
}

export function inboxPage(
  items: ReturnType<typeof notification>[],
  extra: Record<string, unknown> = {},
) {
  return {
    items,
    nextCursor: null,
    unreadCount: items.filter((i) => i.readAt === null).length,
    people: PEOPLE,
    columns: { wfc_todo: { name: "To Do" }, wfc_doing: { name: "In Progress" } },
    multipleWorkspaces: false,
    ...extra,
  };
}
