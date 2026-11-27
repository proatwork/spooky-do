/** Hono environment shared by every route. */
import type { Auth } from "../auth/instance";
import type { AppConfig } from "../env";
import type { Actor, WorkspaceScope } from "../repositories/scope";

export interface Principal extends Actor {
  image: string | null;
  position: string | null;
  mustChangePassword: boolean;
  sessionId: string;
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
  const auth = await getAuth(c.env.DB, c.var.config);
  c.set("auth", auth);
  return auth;
}
