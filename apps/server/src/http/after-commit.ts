/**
 * Wakes the outbox drain after a successful write (feature 006 research R1). One middleware for
 * every workspace write instead of a call in each route: a write that recorded no change event
 * costs one Queue message and an empty drain. It makes no D1 query, so request budgets don't move.
 */
import type { MiddlewareHandler } from "hono";
import { wakeOutbox } from "../ports/jobs";
import type { AppEnv } from "./context";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const afterCommit: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (!WRITE_METHODS.has(c.req.method) || c.res.status >= 400) return;
  c.executionCtx.waitUntil(wakeOutbox(c.env.EVENTS));
};
