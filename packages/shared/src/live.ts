/**
 * Live-channel messages (contracts/live-channel.md). They carry only IDs and codes; the client
 * looks up the wording in its catalog. `bySelf` marks a change the person made themselves: it is
 * never sent to the acting session, and other sessions update without a notice.
 */
import type { WorkspaceRole } from "./schemas";

interface Base {
  at: number;
  bySelf?: true;
}

export type LiveMessage =
  | (Base & {
      type: "ACCESS_REVOKED";
      workspaceId: string;
      workspaceName: string;
      byAdminName: string;
    })
  | (Base & { type: "ROLE_CHANGED"; workspaceId: string; role: WorkspaceRole })
  | (Base & { type: "WORKSPACE_ARCHIVED"; workspaceId: string })
  | (Base & { type: "SESSIONS_ENDED"; sessionIds: string[] | "all" })
  | (Base & { type: "ACCOUNT_DEACTIVATED" })
  // Feature 006 (contracts/live-channel.md "Notification messages").
  | (Base & { type: "NOTIFICATIONS_CHANGED"; unreadCount: number })
  | (Base & { type: "MY_TASKS_CHANGED"; workspaceId: string });

export type LiveMessageType = LiveMessage["type"];

/** The client sends this every 30 s; the Durable Object answers "pong" without waking up. */
export const LIVE_PING = "ping";
export const LIVE_PONG = "pong";
export const LIVE_PING_INTERVAL_MS = 30_000;
/** Close code the server uses when it ends a session's socket on purpose. */
export const LIVE_CLOSE_SESSION_ENDED = 4001;
/** Close code asking the client to reconnect, so its access is checked again (feature 003). */
export const LIVE_CLOSE_RECHECK = 4002;

/**
 * Project hub messages (feature 003 contracts/live-channel.md "Project hub"). They name what
 * changed; the client refetches it. Never sent to the session that made the change.
 */
export type ProjectLiveMessage = {
  at: number;
  projectId: string;
  projectKey: string;
} & (
  | { type: "TASK_CREATED"; ref: string }
  | { type: "TASK_UPDATED"; ref: string }
  | { type: "TASK_MOVED"; ref: string }
  | { type: "TASK_REPARENTED"; ref: string }
  | { type: "TASK_ARCHIVED"; ref: string; byName: string }
  | { type: "TASK_RESTORED"; ref: string }
  | { type: "PROJECT_UPDATED" }
  | { type: "PROJECT_ARCHIVED"; byName: string }
  | { type: "PROJECT_RESTORED" }
  // Feature 004 (contracts/live-channel.md).
  | { type: "COMMENT_CREATED"; ref: string; commentId: string }
  | { type: "COMMENT_UPDATED"; ref: string; commentId: string }
  | { type: "COMMENT_DELETED"; ref: string; commentId: string }
  // Feature 009: the project's columns changed; refetch the project and its column pages.
  | { type: "WORKFLOW_CHANGED" }
  // Feature 008 research R14: a task's files, a comment's reactions, a thread's state.
  | { type: "ATTACHMENT_ADDED"; ref: string; attachmentId: string }
  | { type: "ATTACHMENT_REMOVED"; ref: string; attachmentId: string }
  | { type: "COMMENT_REACTED"; ref: string; commentId: string }
  | { type: "THREAD_RESOLVED"; ref: string; commentId: string }
);

export const PROJECT_LIVE_PATH = "/ws/project";
