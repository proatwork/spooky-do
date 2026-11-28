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
import { getDomainSettings } from "./repositories/settings";

const CALLBACK_PREFIX = "/api/auth/callback/";

import { readConfig } from "./env";
import { afterCommit } from "./http/after-commit";
import { isPublicAuthRoute } from "./http/auth-routes";
import { type AppEnv, ensureAuth } from "./http/context";
import { AppError, onError, validationHook } from "./http/errors";
import { servePage } from "./http/page";
import { authRateLimit, sensitiveRateLimit } from "./http/rate-limit";
import { drainOutbox } from "./jobs/outbox-drain";
import { runRetention } from "./jobs/retention";
import { type OutboxMessage, wakeOutbox } from "./ports/jobs";
import { hasStaleUndelivered } from "./repositories/outbox";
import { adminAuditRoutes } from "./routes/admin/audit";
import { adminDomainRoutes } from "./routes/admin/domains";
import { adminProviderRoutes } from "./routes/admin/providers";
import { adminUserRoutes } from "./routes/admin/users";
import { testCallbackInterceptor } from "./routes/auth-test-callback";
import { avatarRoutes } from "./routes/avatars";
import { commentRoutes } from "./routes/comments";
import { healthRoutes } from "./routes/health";
import { invitationRoutes } from "./routes/invitations";
import { meRoutes } from "./routes/me";
import { notificationRoutes } from "./routes/notifications";
import { onboardingRoutes } from "./routes/onboarding";
import { projectRoutes } from "./routes/projects";
import { setupRoutes } from "./routes/setup";
import { taskRoutes } from "./routes/tasks";
import { workspaceRoutes } from "./routes/workspaces";
import { wsRoutes } from "./routes/ws";

// Fail fast: a deployment without its required secrets doesn't start (constitution VII).
readConfig(env as unknown as Record<string, unknown>);

export const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

app.onError(onError);

app.use("*", async (c, next) => {
  const config = readConfig(c.env as unknown as Record<string, unknown>);
  c.set("config", config);
  await next();
});

// Research R17: cookie-authenticated writes outside /api/auth must come from our own origin.
app.use("/api/*", async (c, next) => {
  if (c.req.path.startsWith("/api/auth/")) return next();
  return csrf()(c, next);
});

// Feature 006 research R1: every successful workspace write wakes the outbox drain.
app.use("/api/workspaces/*", afterCommit);

app.post("/api/setup/claim", sensitiveRateLimit);
app.post("/api/me/password", sensitiveRateLimit);
app.post("/api/invitations/:id/accept", authRateLimit);
app.post("/api/invitations/:id/accept/social", authRateLimit);

app.on(["GET", "POST"], "/api/auth/*", authRateLimit, testCallbackInterceptor, async (c) => {
  if (!isPublicAuthRoute(c.req.path)) throw new AppError("NOT_FOUND");
  const res = await (await ensureAuth(c)).handler(c.req.raw);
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

/** Every route module, chained so `AppType` carries their schemas for the typed client. */
const routes = app
  .route("/", healthRoutes)
  .route("/", setupRoutes)
  .route("/", meRoutes)
  .route("/", notificationRoutes)
  .route("/", avatarRoutes)
  .route("/", workspaceRoutes)
  .route("/", onboardingRoutes)
  .route("/", invitationRoutes)
  .route("/", adminUserRoutes)
  .route("/", adminProviderRoutes)
  .route("/", adminDomainRoutes)
  .route("/", adminAuditRoutes)
  .route("/", projectRoutes)
  .route("/", taskRoutes)
  .route("/", commentRoutes);

app.all("/api/*", () => {
  throw new AppError("NOT_FOUND");
});

// Unmatched live-channel paths keep Hono's plain 404 rather than getting the SPA page.
app.all("/ws/*", (c) => c.notFound());

// Everything else is a page or a static file (feature 002 research R6). `run_worker_first` in
// wrangler.jsonc sends navigations here and keeps `/assets/*` on the asset server.
app.all("*", (c) => servePage(c.req.raw, c.env.ASSETS, c.var.config.appName));

export type AppType = typeof routes;

/** Cron expressions in wrangler.jsonc (research R9). */
export const SWEEP_CRON = "* * * * *";
export const RETENTION_CRON = "17 3 * * *";
/** The sweep re-wakes the drain once an event has waited this long (research R1). */
export const SWEEP_AGE_MS = 30_000;

/** Outbox consumer: wake-ups are idempotent, so one drain serves the whole batch. */
export async function queue(batch: MessageBatch<OutboxMessage>, workerEnv: Env): Promise<void> {
  await drainOutbox(workerEnv);
  batch.ackAll();
}

export async function scheduled(controller: ScheduledController, workerEnv: Env): Promise<void> {
  if (controller.cron === RETENTION_CRON) {
    await runRetention(workerEnv);
    return;
  }
  // Cron only enqueues work (constitution I, IV).
  if (await hasStaleUndelivered(workerEnv.DB, SWEEP_AGE_MS)) await wakeOutbox(workerEnv.EVENTS);
}

export default {
  fetch: app.fetch,
  queue,
  scheduled,
} satisfies ExportedHandler<AppEnv["Bindings"], OutboxMessage>;

export { ProjectHub } from "./live/ProjectHub";
export { UserChannel } from "./live/UserChannel";
