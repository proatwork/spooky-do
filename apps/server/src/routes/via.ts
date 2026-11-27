/**
 * Through what a change was made (feature 003 research R8, data-model.md `change_event.via`).
 * Until API tokens exist every request is the web app's cookie session.
 */
import type { ChangeVia } from "@ppm/shared";
import type { Context } from "hono";
import type { AppEnv } from "../http/context";

export function requestVia(_c: Context<AppEnv>): ChangeVia {
  return "app";
}
