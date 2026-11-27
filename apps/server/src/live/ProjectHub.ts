/**
 * Per-project live hub (feature 003 research R9; constitution X). One Durable Object per project,
 * with WebSocket Hibernation like `UserChannel`. It holds no data of record (constitution I).
 */
import { DurableObject } from "cloudflare:workers";
import { LIVE_PING, LIVE_PONG, type ProjectLiveMessage } from "@ppm/shared";
import { SESSION_ID_HEADER } from "./UserChannel";

const SESSION_TAG_PREFIX = "session:";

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
    if (request.headers.get("upgrade") !== "websocket" || !sessionId) {
      return new Response("Expected an authenticated WebSocket upgrade", { status: 400 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [`${SESSION_TAG_PREFIX}${sessionId}`]);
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

  override async webSocketMessage(): Promise<void> {}

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code, "Closing");
    } catch {
      // Already closed.
    }
  }
}
