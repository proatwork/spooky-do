/** Daily retention (feature 006 research R10, spec FR-028): notifications live 30 days. */
import { NOTIFICATION_RETENTION_MS } from "@ppm/shared";
import { clock } from "../ports/clock";
import { purgeExpired } from "../repositories/notifications";

export function runRetention(env: Env) {
  return purgeExpired(env.DB, clock().now() - NOTIFICATION_RETENTION_MS);
}
