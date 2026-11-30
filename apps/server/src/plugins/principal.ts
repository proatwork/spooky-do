/**
 * Plugin principals (feature 011 research R4, R5, R6): a bearer token becomes the installation's
 * robot member, with its scopes and workspace, after one query that also handles revocation (an
 * uninstalled installation, or one whose scopes changed since the token was minted, is gone).
 * Calls are rate limited per installation.
 */
import { DEFAULT_ACCENT, DEFAULT_THEME, type PluginScope } from "@ppm/shared";
import type { Context } from "hono";
import type { AppEnv, Principal } from "../http/context";
import { AppError } from "../http/errors";
import { RATE_LIMIT_PERIOD_SECONDS } from "../http/rate-limit";
import { clock } from "../ports/clock";
import { tokenInstallation } from "../repositories/plugins";
import { isPluginToken, verifyPluginToken } from "./token";

const BEARER = /^Bearer\s+(\S+)$/i;

/** The bearer token of a request, when it carries a plugin token. */
export function pluginBearer(request: Request): string | null {
  const match = BEARER.exec(request.headers.get("authorization") ?? "");
  const token = match?.[1];
  return token && isPluginToken(token) ? token : null;
}

/** The principal a plugin token stands for; UNAUTHENTICATED when it isn't valid any more. */
export async function pluginPrincipal(c: Context<AppEnv>, token: string): Promise<Principal> {
  const now = clock().now();
  const claims = await verifyPluginToken(c.var.config.authSecret, token, now);
  if (!claims) throw new AppError("UNAUTHENTICATED");
  const row = await tokenInstallation(c.env.DB, claims);
  if (!row) throw new AppError("UNAUTHENTICATED");
  const { success } = await c.env.PLUGIN_RATE_LIMITER.limit({ key: row.id });
  if (!success) {
    throw new AppError(
      "RATE_LIMITED",
      { retryAfterSeconds: RATE_LIMIT_PERIOD_SECONDS },
      undefined,
      "pluginErrors.RATE_LIMITED",
    );
  }
  return {
    userId: row.robot_user_id,
    name: row.name,
    email: row.email,
    image: null,
    position: null,
    isDeploymentAdmin: false,
    mustChangePassword: false,
    appearance: { theme: DEFAULT_THEME, accent: DEFAULT_ACCENT },
    digest: { frequency: "off", timeZone: null },
    sessionId: `plugin:${row.id}`,
    plugin: {
      pluginId: row.plugin_id,
      installationId: row.id,
      workspaceId: row.workspace_id,
      // The approved scopes (FR-005); approving a newer manifest replaces them.
      scopes: JSON.parse(row.scopes) as PluginScope[],
      workspaceArchived: row.archived_at !== null,
    },
  };
}
