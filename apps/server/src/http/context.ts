/** Hono environment shared by every route. */
import type { Appearance, DigestFrequency, PluginScope } from "@ppm/shared";
import type { Auth } from "../auth/instance";
import type { AppConfig } from "../env";
import type { Actor, WorkspaceScope } from "../repositories/scope";

export interface Principal extends Actor {
  image: string | null;
  position: string | null;
  mustChangePassword: boolean;
  /** Arrives with the session lookup, at no extra query (research R4). */
  appearance: Appearance;
  /** Feature 007 data-model.md `user.digestFrequency`, `user.timeZone`. */
  digest: { frequency: DigestFrequency; timeZone: string | null };
  sessionId: string;
  /** Feature 011: set when a plugin's token, not a person's session, made the request. */
  plugin?: {
    pluginId: string;
    installationId: string;
    workspaceId: string;
    scopes: PluginScope[];
    /** Archived workspaces are read-only for plugins too (spec Edge Cases). */
    workspaceArchived: boolean;
  };
  /** Feature 013: set when an AI client, through MCP, made the request for this person. */
  mcp?: { clientId: string };
}

import type { Context } from "hono";
import { getAuth } from "../auth/instance";

export interface AppEnv {
  Bindings: Env & { SETUP_CODE?: string };
  Variables: {
    config: AppConfig;
    /** Set by `ensureAuth`; routes that don't need auth never build or check the instance. */
    auth: Auth;
    principal: Principal;
    scope: WorkspaceScope;
  };
}

/** The better-auth instance for this request, resolved on first use. */
export async function ensureAuth(c: Context<AppEnv>): Promise<Auth> {
  const existing = c.get("auth");
  if (existing) return existing;
  const auth = await getAuth(c.env.DB, c.var.config, new URL(c.req.url).origin);
  c.set("auth", auth);
  return auth;
}
