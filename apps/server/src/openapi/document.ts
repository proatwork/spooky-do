/**
 * The published API contract (constitution III): our zod-openapi routes merged with the
 * better-auth routes the browser may call (research R18, plan.md Complexity Tracking for III).
 */
import type { Auth } from "../auth/instance";
import { isPublicAuthRoute } from "../http/auth-routes";
import type { app as App } from "../index";

export const API_INFO = { title: "PPM API", version: "0.1.0" } as const;
const AUTH_BASE = "/api/auth";

export async function buildOpenApiDocument(
  app: typeof App,
  auth: Auth,
): Promise<Record<string, unknown>> {
  const ours = app.getOpenAPI31Document({ openapi: "3.1.0", info: API_INFO });
  const theirs = (await auth.api.generateOpenAPISchema()) as {
    paths?: Record<string, unknown>;
    components?: { schemas?: Record<string, unknown> };
  };
  const authPaths = Object.fromEntries(
    Object.entries(theirs.paths ?? {})
      .map(([path, item]) => [`${AUTH_BASE}${path}`, item] as const)
      .filter(([path]) => isPublicAuthRoute(path.replace(/\{[^}]+\}/g, "x")))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  return {
    ...ours,
    paths: { ...ours.paths, ...authPaths },
    components: {
      ...ours.components,
      schemas: { ...(ours.components?.schemas ?? {}), ...(theirs.components?.schemas ?? {}) },
    },
  };
}
