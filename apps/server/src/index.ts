/**
 * The single Worker (plan.md): the Hono API under /api, better-auth under /api/auth, the live
 * channel under /ws, and the SPA served from static assets for everything else, with the product
 * name written into each page (http/page.ts).
 */
import { env } from "cloudflare:workers";
import { OpenAPIHono } from "@hono/zod-openapi";
import { csrf } from "hono/csrf";
import { domainList } from "./auth/domains";
import { mapAuthErrorResponse, mapCallbackRedirect } from "./auth/error-mapping";
import { PROVIDER_LABEL } from "./auth/provider-test";
import { countingD1 } from "./http/budget";
import { pluginBearer } from "./plugins/principal";
import { queryBudgetFor } from "./plugins/registry";
import { getDomainSettings } from "./repositories/settings";

const CALLBACK_PREFIX = "/api/auth/callback/";
const UNSUBSCRIBE_PREFIX = "/api/unsubscribe/";

import { checkBindings, readConfig } from "./env";
import { afterCommit } from "./http/after-commit";
import { isOAuthProtocolRoute, isPublicAuthRoute } from "./http/auth-routes";
import { type AppEnv, ensureAuth } from "./http/context";
import { AppError, onError, validationHook } from "./http/errors";
import { PUBLIC_PAGE_HEADERS, servePage } from "./http/page";
import { authRateLimit, sensitiveRateLimit, shareRateLimit } from "./http/rate-limit";
import { isHandedOff, requireSession } from "./http/session";
import { type QueueMessage, queue, scheduled } from "./jobs/handlers";
import { mcpRoutes } from "./mcp/handler";
import { ensureMcpResource, needsMcpResource } from "./mcp/resource";
import { wellKnownRoutes } from "./mcp/well-known";
import { adminAuditRoutes } from "./routes/admin/audit";
import { adminBackupRoutes } from "./routes/admin/backups";
import { adminDomainRoutes } from "./routes/admin/domains";
import { adminEmailRoutes } from "./routes/admin/email";
import { adminProviderRoutes } from "./routes/admin/providers";
import { adminStorageRoutes } from "./routes/admin/storage";
import { adminUserRoutes } from "./routes/admin/users";
import { attachmentRoutes } from "./routes/attachments";
import { testCallbackInterceptor } from "./routes/auth-test-callback";
import { avatarRoutes } from "./routes/avatars";
import { commentRoutes } from "./routes/comments";
import { healthRoutes } from "./routes/health";
import { invitationRoutes } from "./routes/invitations";
import { labelRoutes } from "./routes/labels";
import { meRoutes } from "./routes/me";
import { meMcpRoutes, requireWorkspaceToConsent } from "./routes/me-mcp";
import { notificationRoutes } from "./routes/notifications";
import { onboardingRoutes } from "./routes/onboarding";
import { pluginRoutes } from "./routes/plugins";
import { projectRoutes } from "./routes/projects";
import { publicLinkRoutes } from "./routes/public-link";
import { searchRoutes } from "./routes/search";
import { setupRoutes } from "./routes/setup";
import { shareRoutes } from "./routes/share";
import { taskRefRoutes } from "./routes/task-refs";
import { taskRoutes } from "./routes/tasks";
import { templateRouteSet } from "./routes/templates";
import { unsubscribeRoutes } from "./routes/unsubscribe";
import { workspaceRoutes } from "./routes/workspaces";
import { wsRoutes } from "./routes/ws";

// Fail fast: a deployment without its required secrets doesn't start (constitution VII).
readConfig(env as unknown as Record<string, unknown>);
checkBindings(env as unknown as Record<string, unknown>);

export const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

app.onError(onError);

app.use("*", async (c, next) => {
  const config = readConfig(c.env as unknown as Record<string, unknown>);
  c.set("config", config);
  await next();
});

// Feature 014 research R7: public links aren't cached, indexed or passed on as a referrer, and are
// rate limited per IP. The headers go on errors too.
app.use("/api/share/*", async (c, next) => {
  for (const [name, value] of Object.entries(PUBLIC_PAGE_HEADERS)) c.header(name, value);
  await next();
  for (const [name, value] of Object.entries(PUBLIC_PAGE_HEADERS)) c.res.headers.set(name, value);
});
app.use("/api/share/*", shareRateLimit);

// Research R17: cookie-authenticated writes outside /api/auth must come from our own origin.
app.use("/api/*", async (c, next) => {
  if (c.req.path.startsWith("/api/auth/")) return next();
  // Feature 007 research R10: mail providers post one-click unsubscribes from their own servers
  // (RFC 8058). The signed token is the proof, and no cookie is read.
  if (c.req.path.startsWith(UNSUBSCRIBE_PREFIX)) return next();
  // Feature 011 research R4: a plugin's bearer token, with no cookie, can't be forged by a page.
  if (pluginBearer(c.req.raw) && !c.req.header("cookie")) return next();
  // Feature 013 research R8: a tool call's in-process request; no page can create one.
  if (isHandedOff(c.req.raw)) return next();
  return csrf()(c, next);
});

// Feature 006 research R1: every successful workspace write wakes the outbox drain.
app.use("/api/workspaces/*", afterCommit);

app.post("/api/setup/claim", sensitiveRateLimit);
app.post("/api/me/password", sensitiveRateLimit);
// Feature 013 US1 scenario 3: only a member of some workspace can allow an AI client.
app.post("/api/auth/oauth2/consent", requireSession, requireWorkspaceToConsent);
app.post("/api/invitations/:id/accept", authRateLimit);
app.post("/api/invitations/:id/accept/social", authRateLimit);
app.on(["GET", "POST"], `${UNSUBSCRIBE_PREFIX}*`, authRateLimit);

app.on(["GET", "POST"], "/api/auth/*", authRateLimit, testCallbackInterceptor, async (c) => {
  if (!isPublicAuthRoute(c.req.path)) throw new AppError("NOT_FOUND");
  if (needsMcpResource(c.req.path)) await ensureMcpResource(c.env.DB, new URL(c.req.url).origin);
  const res = await (await ensureAuth(c)).handler(c.req.raw);
  if (isOAuthProtocolRoute(c.req.path)) return res;
  const provider = c.req.path.startsWith(CALLBACK_PREFIX)
    ? c.req.path.slice(CALLBACK_PREFIX.length)
    : undefined;
  const mapped = await mapCallbackRedirect(res, new URL(c.req.url).origin, {
    ...(provider
      ? { provider: PROVIDER_LABEL[provider as keyof typeof PROVIDER_LABEL] ?? provider }
      : {}),
    domains: async () => domainList(await getDomainSettings(c.env.DB)),
  });
  return mapAuthErrorResponse(mapped);
});

app.route("/", wsRoutes);

// Feature 013: discovery documents and the MCP endpoint. Tool calls re-enter the app in process.
app.route("/", wellKnownRoutes);
app.route(
  "/",
  mcpRoutes((request, bindings, ctx) => app.fetch(request, bindings, ctx)),
);

/** Every route module, chained so `AppType` carries their schemas for the typed client. */
const routes = app
  .route("/", healthRoutes)
  .route("/", setupRoutes)
  .route("/", meRoutes)
  .route("/", meMcpRoutes)
  .route("/", notificationRoutes)
  .route("/", avatarRoutes)
  .route("/", workspaceRoutes)
  .route("/", onboardingRoutes)
  .route("/", invitationRoutes)
  .route("/", adminUserRoutes)
  .route("/", adminProviderRoutes)
  .route("/", adminDomainRoutes)
  .route("/", adminAuditRoutes)
  .route("/", adminEmailRoutes)
  .route("/", adminStorageRoutes)
  .route("/", adminBackupRoutes)
  .route("/", projectRoutes)
  .route("/", publicLinkRoutes)
  .route("/", taskRoutes)
  .route("/", commentRoutes)
  .route("/", attachmentRoutes)
  .route("/", taskRefRoutes)
  .route("/", labelRoutes)
  .route("/", templateRouteSet)
  .route("/", searchRoutes)
  .route("/", pluginRoutes)
  .route("/", unsubscribeRoutes)
  .route("/", shareRoutes);

app.all("/api/*", () => {
  throw new AppError("NOT_FOUND");
});

// Unmatched live-channel paths keep Hono's plain 404 rather than getting the SPA page.
app.all("/ws/*", (c) => c.notFound());

// Everything else is a page or a static file (feature 002 research R6). `run_worker_first` in
// wrangler.jsonc sends navigations here and keeps `/assets/*` on the asset server.
app.all("*", (c) => servePage(c.req.raw, c.env.ASSETS, c.var.config.appName));

export type AppType = typeof routes;

/**
 * Feature 011 research R6: a plugin's request runs against a D1 wrapper that counts its queries
 * and stops at the plugin's budget. A new env object per request, so nobody else is counted.
 */
function fetchWithBudget(request: Request, env: AppEnv["Bindings"], ctx: ExecutionContext) {
  const token = pluginBearer(request);
  if (!token) return app.fetch(request, env, ctx);
  return app.fetch(request, { ...env, DB: countingD1(env.DB, queryBudgetFor(token)).db }, ctx);
}

export default {
  fetch: fetchWithBudget,
  queue,
  scheduled,
} satisfies ExportedHandler<AppEnv["Bindings"], QueueMessage>;

export { ProjectHub } from "./live/ProjectHub";
export { UserChannel } from "./live/UserChannel";
