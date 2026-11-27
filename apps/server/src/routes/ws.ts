/**
 * `GET /ws/user`: upgrades to the person's live channel (contracts/live-channel.md). The Worker
 * checks the session and the Origin before anything reaches the Durable Object, so a refused
 * upgrade never creates one.
 */
import { Hono } from "hono";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { resolvePrincipal } from "../http/session";
import { SESSION_ID_HEADER } from "../live/UserChannel";

export const wsRoutes = new Hono<AppEnv>().get("/ws/user", async (c) => {
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected a WebSocket upgrade", 426);
  }
  if (c.req.header("origin") !== new URL(c.req.url).origin) throw new AppError("FORBIDDEN");
  const principal = await resolvePrincipal(c);
  if (!principal) throw new AppError("UNAUTHENTICATED");
  const headers = new Headers({ upgrade: "websocket", [SESSION_ID_HEADER]: principal.sessionId });
  return c.env.USER_CHANNEL.getByName(principal.userId).fetch(new Request(c.req.url, { headers }));
});
