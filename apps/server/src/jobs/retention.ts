/**
 * Daily retention (feature 006 research R10, spec FR-028; feature 007 FR-032): notifications and
 * delivery log entries live 30 days. Feature 015 R9: expired sign-in rows go too. Feature 008
 * R11: files removed 35 days ago and abandoned uploads.
 */
import { NOTIFICATION_RETENTION_MS } from "@ppm/shared";
import { clock } from "../ports/clock";
import { purgeOldDeliveries } from "../repositories/deliveries";
import { purgeExpired } from "../repositories/notifications";
import { purgeOldPluginDeliveries } from "../repositories/plugin-deliveries";
import { purgeExpiredAuth } from "../repositories/sessions";
import { purgeAttachments } from "./attachment-retention";

export async function runRetention(env: Env) {
  const now = clock().now();
  const purged = await purgeExpired(env.DB, now - NOTIFICATION_RETENTION_MS);
  return {
    ...purged,
    deliveries: await purgeOldDeliveries(env.DB, now),
    // Feature 011 FR-010: plugin delivery logs and runs live 30 days too.
    pluginDeliveries: await purgeOldPluginDeliveries(env.DB, now),
    auth: await purgeExpiredAuth(env.DB, now),
    // Feature 008 FR-010: removed files after 35 days, abandoned uploads after a day.
    attachments: await purgeAttachments(env, now),
  };
}
