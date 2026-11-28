/** Feature 006 contracts/live-channel.md "Notification messages": what the client does with them. */
import "../src/i18n";
import { describe, expect, it, vi } from "vitest";
import { handleLiveMessage } from "../src/lib/live";
import { myTasksKeys } from "../src/lib/my-tasks";
import { notificationKeys } from "../src/lib/notifications";
import { newQueryClient } from "./helpers";

function deps() {
  const queryClient = newQueryClient();
  return {
    queryClient,
    notify: vi.fn(),
    navigate: vi.fn(),
    currentPath: () => "/inbox",
    sessionId: "s1",
    end: vi.fn(),
  };
}

describe("notification live messages", () => {
  it("sets the bell count and refreshes open inboxes", async () => {
    const d = deps();
    d.queryClient.setQueryData(notificationKeys.count, 0);
    d.queryClient.setQueryData(notificationKeys.inbox(false), { pages: [], pageParams: [] });
    const invalidate = vi.spyOn(d.queryClient, "invalidateQueries");
    await handleLiveMessage({ type: "NOTIFICATIONS_CHANGED", unreadCount: 3, at: 1 }, d);
    expect(d.queryClient.getQueryData(notificationKeys.count)).toBe(3);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications", "inbox"] });
    expect(d.notify).not.toHaveBeenCalled();
  });

  it("refreshes My tasks for the workspace named", async () => {
    const d = deps();
    const invalidate = vi.spyOn(d.queryClient, "invalidateQueries");
    await handleLiveMessage({ type: "MY_TASKS_CHANGED", workspaceId: "eng", at: 1 }, d);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: myTasksKeys.workspace("eng") });
  });
});
