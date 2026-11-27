/**
 * Pushes to a user's live channel (contracts/live-channel.md). Always called after the D1 write
 * has committed. Best-effort: access checks never rely on a push, because every API request
 * checks again (constitution VI), and clients re-check after reconnecting.
 */
import { LIVE_CLOSE_RECHECK, type LiveMessage } from "@ppm/shared";
import { clock } from "../ports/clock";

type Payload = LiveMessage extends infer M
  ? M extends LiveMessage
    ? Omit<M, "at">
    : never
  : never;

export interface PushOptions {
  /** The acting session, for changes a person makes to themselves (constitution X). */
  excludeSessionId?: string;
}

export async function pushToUser(
  env: Env,
  userId: string,
  message: Payload,
  opts: PushOptions = {},
): Promise<number> {
  try {
    const full = {
      ...message,
      at: clock().now(),
      ...(opts.excludeSessionId ? { bySelf: true as const } : {}),
    } as LiveMessage;
    const { delivered } = await env.USER_CHANNEL.getByName(userId).notify(full, opts);
    return delivered;
  } catch (error) {
    console.error("live push failed", String(error));
    return 0;
  }
}

export async function closeUserSessions(
  env: Env,
  userId: string,
  sessionIds: string[] | "all",
): Promise<void> {
  try {
    await env.USER_CHANNEL.getByName(userId).closeSessions(sessionIds);
  } catch (error) {
    console.error("closing live sessions failed", String(error));
  }
  await closeProjectSockets(env, userId, sessionIds);
}

/**
 * Closes a person's project-hub sockets (feature 003). Ending sessions closes them for good;
 * leaving a workspace (`workspaceId`) asks the client to reconnect, so the upgrade checks access
 * again: a deployment admin keeps it (FR-016a), anyone else is refused. Best-effort, like every
 * push, and without touching D1.
 */
export async function closeProjectSockets(
  env: Env,
  userId: string,
  sessionIds: string[] | "all",
  workspaceId?: string,
): Promise<void> {
  try {
    await env.USER_CHANNEL.getByName(userId).closeProjects(
      userId,
      sessionIds,
      workspaceId === undefined ? {} : { workspaceId, code: LIVE_CLOSE_RECHECK },
    );
  } catch (error) {
    console.error("closing project sockets failed", String(error));
  }
}
