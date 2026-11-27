/** Deployment-admin-only routes (spec User Stories 4, 5, 7, 8). */
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";

export const requireDeploymentAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.principal?.isDeploymentAdmin) throw new AppError("FORBIDDEN");
  await next();
});
