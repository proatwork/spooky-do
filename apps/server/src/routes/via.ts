/**
 * Through what a change was made (feature 003 research R8, data-model.md `change_event.via`).
 * A plugin's token makes it `plugin` (feature 011 FR-013), an AI client `mcp` (feature 013
 * FR-007); otherwise it's the web app's session.
 */
import type { ChangeVia } from "@ppm/shared";
import type { Context } from "hono";
import type { AppEnv } from "../http/context";

export function requestVia(c: Context<AppEnv>): ChangeVia {
  const principal = c.var.principal;
  if (principal?.plugin) return "plugin";
  if (principal?.mcp) return "mcp";
  return "app";
}
