/**
 * Admin → Email (feature 007 User Stories 2 and 5, contracts/http-api.md "Email setup"):
 * provider, key, From and the deployment's address; a test email; on and off. Deployment admins
 * only (FR-007). The key is write-only (FR-002).
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  DELIVERY_KINDS,
  DELIVERY_STATUSES,
  EMAIL_PROVIDERS,
  emailSetupInputSchema,
} from "@ppm/shared";
import { escapeHtml } from "../../email/html";
import { fromOf, senderForSetup } from "../../email/sender";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { t } from "../../i18n";
import { newId } from "../../lib/ids";
import { requireDeploymentAdmin } from "../../permissions/deployment-admin";
import { clock } from "../../ports/clock";
import { EmailSendError } from "../../ports/email";
import { encryptSecret } from "../../ports/secrets";
import { decodeDeliveryCursor, listDeliveries } from "../../repositories/deliveries";
import {
  getSetup,
  getSetupView,
  recordTest,
  saveSetup,
  setEnabled,
} from "../../repositories/email-setup";

export const EmailSetupSchema = z
  .object({
    configured: z.boolean(),
    provider: z.enum(EMAIL_PROVIDERS).nullable(),
    hasKey: z.boolean(),
    fromName: z.string().nullable(),
    fromAddress: z.string().nullable(),
    messageStream: z.string().nullable(),
    appUrl: z.string().nullable(),
    enabled: z.boolean(),
    lastTest: z
      .object({ at: z.number(), ok: z.boolean(), message: z.string().nullable() })
      .nullable(),
    testNeeded: z.boolean(),
    lastRunAt: z.number().nullable(),
    recentFailures: z.number(),
  })
  .openapi("EmailSetup");

const guard = [requireSession, requireDeploymentAdmin];

const getRoute = createRoute({
  method: "get",
  path: "/api/admin/email",
  middleware: guard,
  responses: { 200: jsonContent(EmailSetupSchema), ...errorResponses(401, 403) },
});

const putRoute = createRoute({
  method: "put",
  path: "/api/admin/email",
  middleware: guard,
  request: {
    body: { content: { "application/json": { schema: emailSetupInputSchema } }, required: true },
  },
  responses: { 200: jsonContent(EmailSetupSchema), ...errorResponses(401, 403, 422) },
});

const testRoute = createRoute({
  method: "post",
  path: "/api/admin/email/test",
  middleware: guard,
  responses: {
    200: jsonContent(
      z.object({
        ok: z.boolean(),
        message: z.string().nullable(),
        recipient: z.string(),
        setup: EmailSetupSchema,
      }),
    ),
    ...errorResponses(401, 403, 409),
  },
});

const enableRoute = createRoute({
  method: "post",
  path: "/api/admin/email/enable",
  middleware: guard,
  responses: { 200: jsonContent(EmailSetupSchema), ...errorResponses(401, 403, 409) },
});

const disableRoute = createRoute({
  method: "post",
  path: "/api/admin/email/disable",
  middleware: guard,
  responses: { 200: jsonContent(EmailSetupSchema), ...errorResponses(401, 403) },
});

const DeliverySchema = z
  .object({
    id: z.string(),
    recipient: z.string(),
    kind: z.enum(DELIVERY_KINDS),
    status: z.enum(DELIVERY_STATUSES),
    attempts: z.number(),
    provider: z.enum(EMAIL_PROVIDERS).nullable(),
    providerMessageId: z.string().nullable(),
    error: z.string().nullable(),
    entryCount: z.number().nullable(),
    createdAt: z.number(),
    updatedAt: z.number(),
  })
  .openapi("Delivery");

const deliveriesRoute = createRoute({
  method: "get",
  path: "/api/admin/email/deliveries",
  middleware: guard,
  request: {
    query: z.object({
      status: z.enum(DELIVERY_STATUSES).optional(),
      cursor: z.string().max(512).optional(),
    }),
  },
  responses: {
    200: jsonContent(
      z.object({ items: z.array(DeliverySchema), nextCursor: z.string().nullable() }),
    ),
    ...errorResponses(401, 403, 422),
  },
});

export const adminEmailRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) => c.json(await getSetupView(c.env.DB), 200))
  .openapi(putRoute, async (c) => {
    const body = c.req.valid("json");
    const existing = await getSetup(c.env.DB);
    if (!body.apiKey && !existing) {
      throw new AppError("VALIDATION_FAILED", {
        issues: [{ path: "apiKey", message: "required" }],
      });
    }
    const view = await saveSetup(
      c.env.DB,
      existing,
      {
        provider: body.provider,
        apiKeyEnc: body.apiKey
          ? await encryptSecret(c.var.config.secretsKey, body.apiKey)
          : undefined,
        fromName: body.fromName,
        fromAddress: body.fromAddress,
        messageStream: body.messageStream ?? null,
        appUrl: body.appUrl,
      },
      c.var.principal,
      clock().now(),
    );
    return c.json(view, 200);
  })
  .openapi(testRoute, async (c) => {
    const setup = await getSetup(c.env.DB);
    if (!setup) throw new AppError("EMAIL_NOT_SET_UP");
    const actor = c.var.principal;
    const deliveryId = newId();
    const appName = c.var.config.appName;
    let ok = true;
    let reason: string | null = null;
    let messageId: string | null = null;
    try {
      const sender = await senderForSetup(setup, c.var.config.secretsKey, c.env.EMAIL_API_BASE_URL);
      const body = t("email.test.body", { appName });
      ({ messageId } = await sender.send({
        to: actor.email,
        from: fromOf(setup),
        subject: t("email.test.subject", { appName }),
        text: body,
        html: `<p>${escapeHtml(body)}</p>`,
        headers: {},
        idempotencyKey: deliveryId,
      }));
    } catch (e) {
      if (!(e instanceof EmailSendError)) throw e;
      ok = false;
      reason = e.reason;
    }
    const view = await recordTest(
      c.env.DB,
      actor,
      {
        ok,
        reason,
        provider: setup.provider,
        recipient: actor.email,
        messageId,
        deliveryId,
        credentialsUpdatedAt: setup.credentials_updated_at,
      },
      clock().now(),
    );
    return c.json({ ok, message: reason, recipient: actor.email, setup: view }, 200);
  })
  .openapi(enableRoute, async (c) => {
    const view = await setEnabled(c.env.DB, true, c.var.principal, clock().now());
    if (!view) throw new AppError("EMAIL_TEST_NEEDED");
    return c.json(view, 200);
  })
  .openapi(disableRoute, async (c) => {
    const view = await setEnabled(c.env.DB, false, c.var.principal, clock().now());
    return c.json(view ?? (await getSetupView(c.env.DB)), 200);
  })
  .openapi(deliveriesRoute, async (c) => {
    const { status, cursor } = c.req.valid("query");
    const parsed = cursor ? decodeDeliveryCursor(cursor) : null;
    return c.json(await listDeliveries(c.env.DB, { status, cursor: parsed }), 200);
  });
