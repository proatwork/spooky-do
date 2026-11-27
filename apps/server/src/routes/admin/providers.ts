/** Google and Microsoft sign-in settings (spec User Story 4, FR-017, FR-018). Deployment admins only. */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { invalidateAuth } from "../../auth/instance";
import { startProviderTest } from "../../auth/provider-test";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { closeUserSessions, pushToUser } from "../../live/push";
import { requireDeploymentAdmin } from "../../permissions/deployment-admin";
import { clock } from "../../ports/clock";
import { encryptSecret } from "../../ports/secrets";
import {
  getProvider,
  listProviders,
  PROVIDER_IDS,
  type ProviderId,
  providerOnlyUserIds,
  saveCredentials,
  setEnabled,
} from "../../repositories/providers";
import { endAllSessions } from "../../repositories/sessions";

const ProviderParam = z.object({ provider: z.enum(["google", "microsoft"]) });
/** Entra tenant IDs are GUIDs. */
const TENANT_ID = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/);
const MAX_CREDENTIAL_LENGTH = 1024;

const ProviderSchema = z
  .object({
    provider: z.enum(["google", "microsoft"]),
    enabled: z.boolean(),
    clientId: z.string().nullable(),
    hasSecret: z.boolean(),
    microsoftTenantId: z.string().nullable(),
    pending: z.boolean(),
    lastTest: z.object({ at: z.number(), ok: z.boolean(), message: z.string() }).nullable(),
  })
  .openapi("SignInProvider");

const guard = [requireSession, requireDeploymentAdmin];

const listRoute = createRoute({
  method: "get",
  path: "/api/admin/providers",
  middleware: guard,
  responses: { 200: jsonContent(z.array(ProviderSchema)), ...errorResponses(401, 403) },
});

const putRoute = createRoute({
  method: "put",
  path: "/api/admin/providers/{provider}",
  middleware: guard,
  request: {
    params: ProviderParam,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            clientId: z.string().trim().min(1).max(MAX_CREDENTIAL_LENGTH),
            clientSecret: z.string().trim().min(1).max(MAX_CREDENTIAL_LENGTH).optional(),
            microsoftTenantId: TENANT_ID.nullable().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ provider: z.enum(["google", "microsoft"]), pending: z.boolean() })),
    ...errorResponses(401, 403, 422),
  },
});

const testRoute = createRoute({
  method: "post",
  path: "/api/admin/providers/{provider}/test",
  middleware: guard,
  request: { params: ProviderParam },
  responses: {
    200: jsonContent(z.object({ authorizeUrl: z.string() })),
    ...errorResponses(401, 403, 409),
  },
});

const enableRoute = createRoute({
  method: "post",
  path: "/api/admin/providers/{provider}/enable",
  middleware: guard,
  request: { params: ProviderParam },
  responses: {
    200: jsonContent(z.object({ provider: z.string() })),
    ...errorResponses(401, 403, 409),
  },
});

const disableRoute = createRoute({
  method: "post",
  path: "/api/admin/providers/{provider}/disable",
  middleware: guard,
  request: {
    params: ProviderParam,
    body: {
      content: {
        "application/json": {
          schema: z.object({ endSessionsOfProviderOnlyUsers: z.boolean().default(false) }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(
      z.object({ provider: z.string(), providerOnlyUsers: z.number(), sessionsEnded: z.number() }),
    ),
    ...errorResponses(401, 403),
  },
});

const providerOnlyCountRoute = createRoute({
  method: "get",
  path: "/api/admin/providers/{provider}/provider-only-users",
  middleware: guard,
  request: { params: ProviderParam },
  responses: { 200: jsonContent(z.object({ count: z.number() })), ...errorResponses(401, 403) },
});

export const adminProviderRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const rows = new Map((await listProviders(c.env.DB)).map((r) => [r.provider, r]));
    // FR-018: the secret is never returned, only whether one is saved.
    const list = PROVIDER_IDS.map((provider) => {
      const r = rows.get(provider);
      return {
        provider,
        enabled: r?.enabled === 1,
        clientId: r?.client_id ?? null,
        hasSecret: Boolean(r?.client_secret_enc),
        microsoftTenantId: r?.microsoft_tenant_id ?? null,
        pending: r?.pending_client_id != null,
        lastTest:
          r?.last_test_at != null
            ? { at: r.last_test_at, ok: r.last_test_ok === 1, message: r.last_test_message ?? "" }
            : null,
      };
    });
    return c.json(list, 200);
  })
  .openapi(putRoute, async (c) => {
    const { provider } = c.req.valid("param");
    const body = c.req.valid("json");
    const existing = await getProvider(c.env.DB, provider);
    if (!body.clientSecret && !existing) {
      throw new AppError("VALIDATION_FAILED", {
        issues: [{ path: "clientSecret", message: "required" }],
      });
    }
    const clientSecretEnc = body.clientSecret
      ? await encryptSecret(c.var.config.secretsKey, body.clientSecret)
      : undefined;
    const result = await saveCredentials(
      c.env.DB,
      provider,
      {
        clientId: body.clientId,
        clientSecretEnc,
        microsoftTenantId:
          provider === "microsoft"
            ? (body.microsoftTenantId ?? existing?.microsoft_tenant_id ?? null)
            : null,
      },
      c.var.principal,
      clock().now(),
    );
    invalidateAuth();
    return c.json({ provider, pending: result.pending }, 200);
  })
  .openapi(testRoute, async (c) => {
    const row = await getProvider(c.env.DB, c.req.valid("param").provider);
    if (!row) throw new AppError("CREDENTIALS_MISSING");
    const authorizeUrl = await startProviderTest({
      d1: c.env.DB,
      secretsKey: c.var.config.secretsKey,
      row,
      origin: new URL(c.req.url).origin,
      actor: c.var.principal,
    });
    return c.json({ authorizeUrl }, 200);
  })
  .openapi(enableRoute, async (c) => {
    const { provider } = c.req.valid("param");
    if (!(await setEnabled(c.env.DB, provider, true, c.var.principal, clock().now())))
      throw new AppError("TEST_REQUIRED");
    invalidateAuth();
    return c.json({ provider }, 200);
  })
  .openapi(providerOnlyCountRoute, async (c) => {
    return c.json(
      { count: (await providerOnlyUserIds(c.env.DB, c.req.valid("param").provider)).length },
      200,
    );
  })
  .openapi(disableRoute, async (c) => {
    const { provider } = c.req.valid("param");
    const { endSessionsOfProviderOnlyUsers } = c.req.valid("json");
    const ids = await providerOnlyUserIds(c.env.DB, provider as ProviderId);
    await setEnabled(c.env.DB, provider, false, c.var.principal, clock().now());
    invalidateAuth();
    let sessionsEnded = 0;
    if (endSessionsOfProviderOnlyUsers && ids.length > 0) {
      const ended = await endAllSessions(c.env.DB, ids);
      for (const [userId, n] of ended) {
        sessionsEnded += n;
        await pushToUser(c.env, userId, { type: "SESSIONS_ENDED", sessionIds: "all" });
        await closeUserSessions(c.env, userId, "all");
      }
    }
    return c.json({ provider, providerOnlyUsers: ids.length, sessionsEnded }, 200);
  });
