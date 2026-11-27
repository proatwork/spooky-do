/** A tiny app with the real auth context and middlewares, for testing middleware in isolation. */
import { env } from "cloudflare:workers";
import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv } from "../../src/http/context";
import { onError } from "../../src/http/errors";
import { requireSession } from "../../src/http/session";
import { auth, testConfig } from "./fixtures";

export function probeApp(path: string, ...middlewares: MiddlewareHandler<AppEnv>[]) {
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.use(async (c, next) => {
    c.set("config", testConfig());
    c.set("auth", await auth());
    await next();
  });
  app.get(path, requireSession, ...middlewares, (c) => c.json({ scope: c.var.scope ?? null }));
  return (url: string, cookie: string) => app.request(url, { headers: { cookie } }, env);
}
