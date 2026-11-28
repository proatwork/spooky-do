/**
 * Unsubscribe links (feature 007 User Story 4, contracts/http-api.md "Unsubscribe"; FR-024–FR-027,
 * research R10). No session: the signed token is the proof. `GET` only checks the token for the
 * page; `POST` turns digests off, from the page's button or a mail app's RFC 8058 one-click.
 * Answers never name the person (FR-026).
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { verifyUnsubscribeToken } from "../lib/unsubscribe-token";
import { personExists, unsubscribe } from "../repositories/digest-settings";

/** Long enough for `{userId}.{signature}`, short enough to refuse junk early. */
const MAX_TOKEN_LENGTH = 200;
const TokenParam = z.object({ token: z.string().min(1).max(MAX_TOKEN_LENGTH) });

const checkRoute = createRoute({
  method: "get",
  path: "/api/unsubscribe/{token}",
  request: { params: TokenParam },
  responses: {
    200: jsonContent(z.object({ valid: z.boolean(), appName: z.string() })),
    ...errorResponses(422, 429),
  },
});

const unsubscribeRoute = createRoute({
  method: "post",
  path: "/api/unsubscribe/{token}",
  request: { params: TokenParam },
  responses: {
    204: { description: "Digests are off." },
    ...errorResponses(404, 422, 429),
  },
});

export const unsubscribeRoutes = new OpenAPIHono<AppEnv>()
  .openapi(checkRoute, async (c) => {
    const userId = await verifyUnsubscribeToken(
      c.var.config.authSecret,
      c.req.valid("param").token,
    );
    const valid = userId !== null && (await personExists(c.env.DB, userId));
    return c.json({ valid, appName: c.var.config.appName }, 200);
  })
  .openapi(unsubscribeRoute, async (c) => {
    const userId = await verifyUnsubscribeToken(
      c.var.config.authSecret,
      c.req.valid("param").token,
    );
    // RFC 8058 sends `List-Unsubscribe=One-Click` as a form; the page sends nothing. Either works.
    if (!userId || !(await unsubscribe(c.env.DB, userId))) throw new AppError("NOT_FOUND");
    return c.body(null, 204);
  });
