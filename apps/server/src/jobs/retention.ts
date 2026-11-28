/**
 * Daily retention (feature 006 research R10, spec FR-028; feature 007 FR-032): notifications and
 * delivery log entries live 30 days.
 */
import { NOTIFICATION_RETENTION_MS } from "@ppm/shared";
import { clock } from "../ports/clock";
import { purgeOldDeliveries } from "../repositories/deliveries";
import { purgeExpired } from "../repositories/notifications";

export async function runRetention(env: Env) {
  const now = clock().now();
  const purged = await purgeExpired(env.DB, now - NOTIFICATION_RETENTION_MS);
  return { ...purged, deliveries: await purgeOldDeliveries(env.DB, now) };
}
