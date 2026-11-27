/**
 * Per-project live hub (feature 003 research R9; constitution X). One Durable Object per project,
 * with WebSocket Hibernation like `UserChannel`. It holds no data of record (constitution I).
 */
import { DurableObject } from "cloudflare:workers";
import {
  LIVE_CLOSE_SESSION_ENDED,
  LIVE_PING,
  LIVE_PONG,
  type ProjectLiveMessage,
} from "@ppm/shared";
import { SESSION_ID_HEADER } from "./UserChannel";

/** The person behind an upgrade, so their sockets can be closed when they lose access. */
export const USER_ID_HEADER = "x-ppm-user-id";
const SESSION_TAG_PREFIX = "session:";
const USER_TAG_PREFIX = "user:";

interface Attachment {
  sessionId: string;
}

export class ProjectHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  override async fetch(request: Request): Promise<Response> {
    const sessionId = request.headers.get(SESSION_ID_HEADER);
    const userId = request.headers.get(USER_ID_HEADER);
    if (request.headers.get("upgrade") !== "websocket" || !sessionId || !userId) {
      return new Response("Expected an authenticated WebSocket upgrade", { status: 400 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [
      `${SESSION_TAG_PREFIX}${sessionId}`,
      `${USER_TAG_PREFIX}${userId}`,
    ]);
    server.serializeAttachment({ sessionId } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Sends a change to everyone watching the project except the session that made it. */
  async publish(
    message: ProjectLiveMessage,
    opts: { excludeSessionId: string },
  ): Promise<{ delivered: number }> {
    const payload = JSON.stringify(message);
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (attachment?.sessionId === opts.excludeSessionId) continue;
      try {
        ws.send(payload);
        delivered++;
      } catch {
        // Closing already; the client refetches after reconnecting.
      }
    }
    return { delivered };
  }

  /**
   * Closes a person's sockets when their access changes: all of them, or those of the given
   * sessions. With `LIVE_CLOSE_RECHECK` the client reconnects and the upgrade checks access again;
   * with `LIVE_CLOSE_SESSION_ENDED` it stays closed.
   */
  async close(
    userId: string,
    sessionIds: string[] | "all",
    code: number = LIVE_CLOSE_SESSION_ENDED,
  ): Promise<void> {
    const sockets =
      sessionIds === "all"
        ? this.ctx.getWebSockets(`${USER_TAG_PREFIX}${userId}`)
        : sessionIds.flatMap((id) => this.ctx.getWebSockets(`${SESSION_TAG_PREFIX}${id}`));
    for (const ws of sockets) {
      try {
        ws.close(code, "Access changed");
      } catch {
        // Already closed.
      }
    }
  }

  override async webSocketMessage(): Promise<void> {}

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code, "Closing");
    } catch {
      // Already closed.
    }
  }
}
