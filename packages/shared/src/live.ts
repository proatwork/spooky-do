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
  | (Base & { type: "ACCOUNT_DEACTIVATED" });

export type LiveMessageType = LiveMessage["type"];

/** The client sends this every 30 s; the Durable Object answers "pong" without waking up. */
export const LIVE_PING = "ping";
export const LIVE_PONG = "pong";
export const LIVE_PING_INTERVAL_MS = 30_000;
/** Close code the server uses when it ends a session's socket on purpose. */
export const LIVE_CLOSE_SESSION_ENDED = 4001;
