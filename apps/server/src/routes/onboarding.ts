/** First-admin onboarding (FR-003a): create the first workspace, then invite colleagues, then done. */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../http/context";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { requireDeploymentAdmin } from "../permissions/deployment-admin";
import { onboardingProgress } from "../repositories/workspaces";

const route = createRoute({
  method: "get",
  path: "/api/onboarding",
  middleware: [requireSession, requireDeploymentAdmin] as const,
  responses: {
    200: jsonContent(
      z.object({
        steps: z.array(z.object({ id: z.enum(["workspace", "invite"]), done: z.boolean() })),
      }),
    ),
    ...errorResponses(401, 403),
  },
});

export const onboardingRoutes = new OpenAPIHono<AppEnv>().openapi(route, async (c) => {
  const progress = await onboardingProgress(c.env.DB);
  return c.json(
    {
      steps: [
        { id: "workspace" as const, done: progress.hasWorkspace },
        { id: "invite" as const, done: progress.hasInvitation },
      ],
    },
    200,
  );
});
