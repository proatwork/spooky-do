/**
 * Claiming a fresh deployment (spec User Story 1, FR-001–FR-003, research R5). Only the request
 * that takes the claim guard may create the first account, which becomes the deployment admin.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { emailSchema, nameSchema, passwordSchema } from "@ppm/shared";
import { withCreationApproval } from "../auth/gate";
import { setupCodeMatches } from "../auth/setup-code";
import { type AppEnv, ensureAuth } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { DEPLOYMENT_ADMIN_ROLE } from "../permissions/roles";
import { clock } from "../ports/clock";
import { completeClaim, getState, releaseClaim, tryStartClaim } from "../repositories/deployment";
import { enabledProviders } from "../repositories/providers";

const SetupStateSchema = z.enum(["no_code", "unclaimed", "claimed"]);

const statusRoute = createRoute({
  method: "get",
  path: "/api/setup/status",
  responses: { 200: jsonContent(z.object({ state: SetupStateSchema })) },
});

/** The enabled sign-in providers, for the sign-in page's buttons (spec User Story 4 scenario 2). */
const providersRoute = createRoute({
  method: "get",
  path: "/api/setup/providers",
  responses: {
    200: jsonContent(z.object({ providers: z.array(z.enum(["google", "microsoft"])) })),
  },
});

const ClaimBody = z.object({
  code: z.string().min(1).max(512),
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});

const claimRoute = createRoute({
  method: "post",
  path: "/api/setup/claim",
  request: { body: { content: { "application/json": { schema: ClaimBody } }, required: true } },
  responses: {
    201: jsonContent(
      z.object({ user: z.object({ id: z.string(), name: z.string(), email: z.string() }) }),
      "Claimed",
    ),
    ...errorResponses(400, 409, 422),
  },
});

export const setupRoutes = new OpenAPIHono<AppEnv>()
  .openapi(statusRoute, async (c) => {
    const state = await getState(c.env.DB);
    if (state.claimed) return c.json({ state: "claimed" as const }, 200);
    return c.json(
      { state: c.var.config.setupCode ? ("unclaimed" as const) : ("no_code" as const) },
      200,
    );
  })
  .openapi(providersRoute, async (c) => {
    return c.json({ providers: await enabledProviders(c.env.DB) }, 200);
  })
  .openapi(claimRoute, async (c) => {
    const body = c.req.valid("json");
    const d1 = c.env.DB;
    const expected = c.var.config.setupCode;

    const state = await getState(d1);
    if (state.claimed) throw new AppError("ALREADY_CLAIMED");
    if (!expected) throw new AppError("NO_SETUP_CODE");
    if (!(await setupCodeMatches(body.code, expected))) throw new AppError("SETUP_CODE_INVALID");

    const startedAt = clock().now();
    if (!(await tryStartClaim(d1, startedAt))) throw new AppError("ALREADY_CLAIMED");

    const auth = await ensureAuth(c);
    let userId: string;
    try {
      const created = await withCreationApproval({ kind: "claim" }, () =>
        auth.api.createUser({
          body: {
            email: body.email,
            name: body.name,
            password: body.password,
            role: DEPLOYMENT_ADMIN_ROLE,
          },
        }),
      );
      userId = created.user.id;
      await completeClaim(d1, { userId, name: body.name, email: body.email }, clock().now());
    } catch (error) {
      await releaseClaim(d1, startedAt);
      throw error;
    }

    const signIn = await auth.api.signInEmail({
      body: { email: body.email, password: body.password },
      headers: c.req.raw.headers,
      asResponse: true,
    });
    const res = c.json({ user: { id: userId, name: body.name, email: body.email } }, 201);
    for (const cookie of signIn.headers.getSetCookie()) res.headers.append("set-cookie", cookie);
    return res;
  });
