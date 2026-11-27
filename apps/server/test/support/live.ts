/** Opens a real WebSocket to /ws/user for a signed-in test user and collects its messages. */
import { exports } from "cloudflare:workers";
import type { LiveMessage } from "@ppm/shared";
import { ORIGIN } from "./fixtures";

export interface TestSocket {
  messages: LiveMessage[];
  closed: { code: number } | null;
  next(timeoutMs?: number): Promise<LiveMessage>;
  send(data: string): void;
  close(): void;
}

const DEFAULT_WAIT_MS = 2000;

export async function openLive(cookie: string, path = "/ws/user"): Promise<TestSocket> {
  const res = await exports.default.fetch(
    new Request(`${ORIGIN}${path}`, { headers: { upgrade: "websocket", cookie, origin: ORIGIN } }),
  );
  const ws = res.webSocket;
  if (res.status !== 101 || !ws) throw new Error(`upgrade failed: ${res.status}`);
  ws.accept();
  let read = 0;
  const socket: TestSocket = {
    messages: [],
    closed: null,
    /** The next unread message, waiting for it if needed. */
    async next(timeoutMs = DEFAULT_WAIT_MS) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (socket.messages.length > read) return socket.messages[read++] as LiveMessage;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("no live message arrived in time");
    },
    send: (data) => ws.send(data),
    close: () => ws.close(),
  };
  ws.addEventListener("message", (e) => {
    const data = typeof e.data === "string" ? e.data : "";
    if (data.startsWith("{")) socket.messages.push(JSON.parse(data) as LiveMessage);
  });
  ws.addEventListener("close", (e) => {
    socket.closed = { code: e.code };
  });
  return socket;
}
