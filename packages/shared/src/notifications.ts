/**
 * Notifications, follows and My tasks (feature 006 data-model.md, research R4, R5, R10, R12).
 * Shared by the API, which enforces them, and the web app, which explains them.
 */
import { z } from "zod";

/** data-model.md `notification.kind` (spec FR-011). */
export const NOTIFICATION_KINDS = ["direct", "update"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** data-model.md `notification_event.reason` (research R4). */
export const NOTIFICATION_REASONS = [
  "mention",
  // Feature 008 research R7: someone replied to your comment.
  "reply",
  "assigned",
  "unassigned",
  "comment",
  "status",
  "priority",
  "due_date",
  "archived",
  "restored",
] as const;
export type NotificationReason = (typeof NOTIFICATION_REASONS)[number];

/** Reasons that always notify and merge only with each other (spec FR-005, FR-011). */
export const DIRECT_REASONS: ReadonlySet<NotificationReason> = new Set([
  "mention",
  "reply",
  "assigned",
  "unassigned",
]);

export function kindOf(reason: NotificationReason): NotificationKind {
  return DIRECT_REASONS.has(reason) ? "direct" : "update";
}

/** data-model.md `notification_setting.type` (spec FR-022). `archived` covers restored too. */
export const NOTIFICATION_SETTING_TYPES = [
  "comment",
  "status",
  "priority",
  "due_date",
  "archived",
] as const;
export type NotificationSettingType = (typeof NOTIFICATION_SETTING_TYPES)[number];

/** Which setting turns an update reason off; direct reasons have none. */
export function settingFor(reason: NotificationReason): NotificationSettingType | null {
  if (DIRECT_REASONS.has(reason)) return null;
  return reason === "restored" ? "archived" : (reason as NotificationSettingType);
}

export type NotificationSettings = Record<NotificationSettingType, boolean>;

export const notificationSettingsPatchSchema = z
  .object(
    Object.fromEntries(NOTIFICATION_SETTING_TYPES.map((t) => [t, z.boolean().optional()])) as {
      [K in NotificationSettingType]: z.ZodOptional<z.ZodBoolean>;
    },
  )
  .strict();

/** A burst ends after this much quiet (spec FR-012). */
export const MERGE_QUIET_MS = 5 * 60_000;
/** A notification stops growing this long after its first event (spec FR-012). */
export const MERGE_MAX_MS = 60 * 60_000;
/** Notifications are deleted this long after their last update (spec FR-028). */
export const NOTIFICATION_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** Inbox entries per page (contracts/http-api.md `GET /me/notifications`). */
export const INBOX_PAGE_SIZE = 50;
/** Covered events returned per notification; the rest are counted (contracts "Notification"). */
export const NOTIFICATION_EVENTS_SHOWN = 20;
/** The most open tasks My tasks lists (spec defined size, research R13). */
export const MY_TASKS_LIMIT = 1000;
/** The most timeline entries a `through` request returns (research R7). */
export const TIMELINE_THROUGH_LIMIT = 500;
/** How long a deep-linked timeline entry stays highlighted (contracts/ui-contract.md). */
export const HIGHLIGHT_MS = 2000;
/** The bell shows "99+" above this (contracts/ui-contract.md). */
export const BELL_MAX_COUNT = 99;
