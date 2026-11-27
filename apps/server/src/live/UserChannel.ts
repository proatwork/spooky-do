/**
 * Per-user live channel (contracts/live-channel.md, research R10). One Durable Object per user,
 * using WebSocket Hibernation: idle sockets cost almost nothing, and pings are answered by the
 * runtime without waking the object. It holds no data of record (constitution I).
 */
import { DurableObject } from "cloudflare:workers";
import { LIVE_CLOSE_SESSION_ENDED, LIVE_PING, LIVE_PONG, type LiveMessage } from "@ppm/shared";

/** Header the Worker sets when it forwards an authenticated upgrade (never client-controlled). */
export const SESSION_ID_HEADER = "x-ppm-session-id";
const SESSION_TAG_PREFIX = "session:";

interface Attachment {
  sessionId: string;
}

export class UserChannel extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  override async fetch(request: Request): Promise<Response> {
    const sessionId = request.headers.get(SESSION_ID_HEADER);
    if (request.headers.get("upgrade") !== "websocket" || !sessionId) {
      return new Response("Expected an authenticated WebSocket upgrade", { status: 400 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [`${SESSION_TAG_PREFIX}${sessionId}`]);
    server.serializeAttachment({ sessionId } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Sends a message to every open socket of this user, except the acting session's. */
  async notify(
    message: LiveMessage,
    opts: { excludeSessionId?: string } = {},
  ): Promise<{ delivered: number }> {
    const payload = JSON.stringify(message);
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (opts.excludeSessionId && attachment?.sessionId === opts.excludeSessionId) continue;
      try {
        ws.send(payload);
        delivered++;
      } catch {
        // The socket is already closing; the client re-checks access on reconnect.
      }
    }
    return { delivered };
  }

  /** Closes the sockets of the given sessions, or all of them. */
  async closeSessions(sessionIds: string[] | "all"): Promise<void> {
    const sockets =
      sessionIds === "all"
        ? this.ctx.getWebSockets()
        : sessionIds.flatMap((id) => this.ctx.getWebSockets(`${SESSION_TAG_PREFIX}${id}`));
    for (const ws of sockets) {
      try {
        ws.close(LIVE_CLOSE_SESSION_ENDED, "Session ended");
      } catch {
        // Already closed.
      }
    }
  }

  /** Clients only send pings, which the auto-response handles; anything else is ignored. */
  override async webSocketMessage(): Promise<void> {}

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code, "Closing");
    } catch {
      // Already closed.
    }
  }
}
