/**
 * Email digests (feature 007 data-model.md "Shared constants", research R1–R12). Shared by the
 * API, which enforces them, and the web app, which explains them.
 */
import { z } from "zod";
import type { NotificationReason } from "./notifications";
import { emailSchema } from "./schemas";

/** data-model.md `email_setup.provider` (spec FR-001). */
export const EMAIL_PROVIDERS = ["resend", "postmark"] as const;
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

/** data-model.md `user.digestFrequency` (spec FR-009). */
export const DIGEST_FREQUENCIES = ["off", "daily", "weekly"] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];
export const DEFAULT_DIGEST_FREQUENCY: DigestFrequency = "daily";

/** data-model.md `notification_email_setting.type` (spec FR-011). */
export const EMAIL_SETTING_TYPES = [
  "mention",
  "assignment",
  "comment",
  "status",
  "priority",
  "due_date",
  "archived",
] as const;
export type EmailSettingType = (typeof EMAIL_SETTING_TYPES)[number];
export type EmailSettings = Record<EmailSettingType, boolean>;

/** Which email choice covers a notification reason (research R7). */
export function emailTypeFor(reason: NotificationReason): EmailSettingType {
  switch (reason) {
    case "assigned":
    case "unassigned":
      return "assignment";
    case "restored":
      return "archived";
    // Feature 008 research R7: replies go with mentions, as "someone spoke to me".
    case "reply":
      return "mention";
    default:
      return reason;
  }
}

/** The reasons an email choice covers; the inverse of `emailTypeFor`. */
export function reasonsFor(type: EmailSettingType): NotificationReason[] {
  switch (type) {
    case "assignment":
      return ["assigned", "unassigned"];
    case "archived":
      return ["archived", "restored"];
    case "mention":
      return ["mention", "reply"];
    default:
      return [type];
  }
}

/** data-model.md `email_delivery.kind` and `email_delivery.status`. */
export const DELIVERY_KINDS = ["digest", "test"] as const;
export type DeliveryKind = (typeof DELIVERY_KINDS)[number];
export const DELIVERY_STATUSES = ["pending", "sent", "failed"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** Local hour digests are sent at, and the weekday weekly ones go out on (spec FR-014). */
export const DIGEST_HOUR = 8;
/** Monday, as `Date.getUTCDay()` counts. */
export const DIGEST_WEEKDAY = 1;
/** Entries listed in one digest; the rest are counted (spec FR-018). */
export const DIGEST_MAX_ENTRIES = 50;
/** How late a digest may go out (spec FR-014). */
export const DIGEST_LAG_MS = 15 * 60_000;
/** The minute cron enqueues a digest scan on minutes divisible by this (research R5). */
export const DIGEST_SCAN_EVERY_MINUTES = 5;
/** People claimed per scan message (research R5, constitution X). */
export const DIGEST_SCAN_CLAIM_LIMIT = 100;

/** Attempts in all for one email, and the waits between them (spec FR-028, research R5). */
export const EMAIL_MAX_ATTEMPTS = 5;
export const EMAIL_RETRY_DELAYS_S = [60, 300, 900, 2400] as const;

/** Delivery log entries are deleted this long after they were written (spec FR-032). */
export const DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60_000;
/** Delivery log entries per page (contracts/http-api.md). */
export const DELIVERY_PAGE_SIZE = 50;
/** "Recent failures" counts failures among this many latest deliveries (contracts "EmailSetup"). */
export const RECENT_DELIVERIES_WINDOW = 20;

/** data-model.md `email_setup.from_name`. */
export const MAX_FROM_NAME_LENGTH = 100;
/** data-model.md `email_setup.from_address`. */
export const MAX_EMAIL_ADDRESS_LENGTH = 254;
/** data-model.md `email_setup.message_stream`. */
export const MAX_MESSAGE_STREAM_LENGTH = 50;
export const DEFAULT_POSTMARK_STREAM = "outbound";
/** data-model.md `email_setup.app_url`. */
export const MAX_APP_URL_LENGTH = 200;
/** data-model.md `user.timeZone`. */
export const MAX_TIME_ZONE_LENGTH = 64;
/** data-model.md `email_delivery.error`. */
export const MAX_DELIVERY_ERROR_LENGTH = 500;
/** An API key longer than this is a paste mistake, not a key. */
export const MAX_API_KEY_LENGTH = 500;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * The deployment's address (data-model.md `email_setup.app_url`): an `https://` origin, or
 * `http://localhost…` for development, with no path. A trailing slash is dropped.
 */
export function normalizeAppUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
  return url.origin.length <= MAX_APP_URL_LENGTH ? url.origin : null;
}

/** Whether `Intl` knows a time zone name (data-model.md `user.timeZone`). */
export function isValidTimeZone(value: string): boolean {
  if (value.length === 0 || value.length > MAX_TIME_ZONE_LENGTH) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const emailSetupInputSchema = z
  .object({
    provider: z.enum(EMAIL_PROVIDERS),
    apiKey: z.string().trim().min(1).max(MAX_API_KEY_LENGTH).optional(),
    fromName: z.string().trim().min(1).max(MAX_FROM_NAME_LENGTH),
    fromAddress: emailSchema.pipe(z.string().max(MAX_EMAIL_ADDRESS_LENGTH)),
    appUrl: z
      .string()
      .max(MAX_APP_URL_LENGTH + 1)
      .transform((v, ctx) => {
        const origin = normalizeAppUrl(v);
        if (origin === null) {
          ctx.addIssue({ code: "custom", message: "Enter an https:// address with no path." });
          return z.NEVER;
        }
        return origin;
      }),
    messageStream: z.string().trim().min(1).max(MAX_MESSAGE_STREAM_LENGTH).nullish(),
  })
  .strict();
export type EmailSetupInput = z.infer<typeof emailSetupInputSchema>;

export const digestSettingsPatchSchema = z
  .object({
    frequency: z.enum(DIGEST_FREQUENCIES).optional(),
    timeZone: z
      .string()
      .refine(isValidTimeZone, { message: "Choose a time zone from the list." })
      .optional(),
  })
  .strict();

export const emailSettingsPatchSchema = z
  .object(
    Object.fromEntries(EMAIL_SETTING_TYPES.map((t) => [t, z.boolean().optional()])) as {
      [K in EmailSettingType]: z.ZodOptional<z.ZodBoolean>;
    },
  )
  .strict();
