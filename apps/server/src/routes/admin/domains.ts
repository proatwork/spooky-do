/** Company domains and "Require company email domains" (spec User Story 5, FR-020, FR-021a). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { companyDomainsSchema } from "@ppm/shared";
import { invalidateAuth } from "../../auth/instance";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { closeUserSessions, pushToUser } from "../../live/push";
import { requireDeploymentAdmin } from "../../permissions/deployment-admin";
import { clock } from "../../ports/clock";
import { endAllSessions } from "../../repositories/sessions";
import {
  getDomainSettings,
  previewEnforcement,
  saveDomainSettings,
} from "../../repositories/settings";
import { activeDeploymentAdminIds } from "../../repositories/users";

const guard = [requireSession, requireDeploymentAdmin];
const SettingsSchema = z
  .object({ companyDomains: z.array(z.string()), requireCompanyDomains: z.boolean() })
  .openapi("DomainSettings");
const Body = z.object({ companyDomains: companyDomainsSchema, requireCompanyDomains: z.boolean() });

const getRoute = createRoute({
  method: "get",
  path: "/api/admin/settings/domains",
  middleware: guard,
  responses: { 200: jsonContent(SettingsSchema), ...errorResponses(401, 403) },
});

const previewRoute = createRoute({
  method: "post",
  path: "/api/admin/settings/domains/preview",
  middleware: guard,
  request: { body: { content: { "application/json": { schema: Body } }, required: true } },
  responses: {
    200: jsonContent(
      z.object({
        affectedAccounts: z.array(
          z.object({ id: z.string(), name: z.string(), email: z.string() }),
        ),
        affectedInvitations: z.number(),
      }),
    ),
    ...errorResponses(401, 403, 422),
  },
});

const putRoute = createRoute({
  method: "put",
  path: "/api/admin/settings/domains",
  middleware: guard,
  request: {
    body: {
      content: { "application/json": { schema: Body.extend({ confirm: z.literal(true) }) } },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ settings: SettingsSchema })),
    ...errorResponses(401, 403, 422),
  },
});

export const adminDomainRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) => c.json(await getDomainSettings(c.env.DB), 200))
  .openapi(previewRoute, async (c) => {
    const { companyDomains, requireCompanyDomains } = c.req.valid("json");
    if (!requireCompanyDomains)
      return c.json({ affectedAccounts: [], affectedInvitations: 0 }, 200);
    return c.json(await previewEnforcement(c.env.DB, companyDomains, clock().now()), 200);
  })
  .openapi(putRoute, async (c) => {
    const { companyDomains, requireCompanyDomains } = c.req.valid("json");
    const now = clock().now();
    const settings = { companyDomains, requireCompanyDomains };
    if (requireCompanyDomains) {
      // Never let enforcement lock every deployment admin out of their own deployment.
      const { affectedAccounts } = await previewEnforcement(c.env.DB, companyDomains, now);
      const blocked = new Set(affectedAccounts.map((a) => a.id));
      const admins = await activeDeploymentAdminIds(c.env.DB);
      if (admins.every((id) => blocked.has(id))) throw new AppError("WOULD_LOCK_OUT_ADMINS");
    }
    await saveDomainSettings(c.env.DB, settings, c.var.principal, now);
    invalidateAuth();
    // Turning enforcement on blocks outside accounts at once, including sessions already open.
    // The sweep runs on every save while enforcement is on, so a failed save can be retried.
    if (requireCompanyDomains) {
      const { affectedAccounts } = await previewEnforcement(c.env.DB, companyDomains, now);
      const ids = affectedAccounts.map((a) => a.id).filter((id) => id !== c.var.principal.userId);
      if (ids.length > 0) {
        const ended = await endAllSessions(c.env.DB, ids);
        for (const userId of ended.keys()) {
          await pushToUser(c.env, userId, { type: "SESSIONS_ENDED", sessionIds: "all" });
          await closeUserSessions(c.env, userId, "all");
        }
      }
    }
    return c.json({ settings }, 200);
  });
