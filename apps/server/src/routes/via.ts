/**
 * Through what a change was made (feature 003 research R8, data-model.md `change_event.via`).
 * A plugin's token makes it `plugin` (feature 011 FR-013); otherwise it's the web app's session.
 */
import type { ChangeVia } from "@ppm/shared";
import type { Context } from "hono";
import type { AppEnv } from "../http/context";

export function requestVia(c: Context<AppEnv>): ChangeVia {
  return c.var.principal?.plugin ? "plugin" : "app";
}
