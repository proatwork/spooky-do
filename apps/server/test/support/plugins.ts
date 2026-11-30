/** Feature 011 test helpers: installing the sample plugin and calling the API as a plugin. */
import { env } from "cloudflare:workers";
import { PLUGIN_SCOPES, type PluginScope } from "@ppm/shared";
import { mintPluginToken } from "../../src/plugins/token";
import { clock } from "../../src/ports/clock";
import { call, json, ORIGIN, req } from "./fixtures";
import type { Team } from "./projects";

export const SAMPLE = "sample";

export interface ApiInstallation {
  id: string;
  pluginId: string;
  robot: { userId: string; name: string };
  scopes: PluginScope[];
  pendingScopes: PluginScope[];
  settings: Record<string, unknown>;
  counts: { failed: number };
}

export const pluginsPath = (workspaceId: string, pluginId = SAMPLE) =>
  `/api/workspaces/${workspaceId}/plugins/${pluginId}`;

/** One installation's routes (feature 012 R15). */
export const installationPath = (workspaceId: string, installationId: string) =>
  `/api/workspaces/${workspaceId}/installations/${installationId}`;

export async function installSample(
  t: Pick<Team, "workspaceId" | "admin">,
  settings: Record<string, unknown> = {},
): Promise<ApiInstallation> {
  const res = await call(
    req(pluginsPath(t.workspaceId), { method: "POST", cookie: t.admin.cookie, body: { settings } }),
  );
  if (res.status !== 201) throw new Error(`install failed: ${res.status} ${await res.text()}`);
  return (await json<{ installation: ApiInstallation }>(res)).installation;
}

/** Gives an installation every scope, as if its manifest asked for them and they were approved. */
export async function grantAllScopes(installationId: string): Promise<void> {
  await env.DB.prepare("update plugin_installation set scopes = ? where id = ?")
    .bind(JSON.stringify(PLUGIN_SCOPES), installationId)
    .run();
}

export async function tokenFor(
  installationId: string,
  opts: { pluginId?: string; scopesVersion?: number; now?: number } = {},
): Promise<string> {
  return mintPluginToken(
    env.AUTH_SECRET,
    {
      pluginId: opts.pluginId ?? SAMPLE,
      installationId,
      scopesVersion: opts.scopesVersion ?? 1,
    },
    opts.now ?? clock().now(),
  );
}

/** A request as a plugin sends it: a bearer token, no cookie, no browser origin. */
export function asPlugin(
  token: string,
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Request {
  return req(path, {
    ...opts,
    origin: null,
    headers: { authorization: `Bearer ${token}` },
  });
}

export { ORIGIN };
