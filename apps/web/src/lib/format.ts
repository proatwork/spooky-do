/** Locale-aware formatting for user-facing values (constitution XIII). */
import { formatBytes as formatSharedBytes } from "@ppm/shared";
import { i18next } from "../i18n";

/** Invitation expiries and similar: a long date such as "December 4, 2026". */
const DATE_STYLE = "long";

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(i18next.language, { dateStyle: DATE_STYLE }).format(new Date(iso));
}

/** Audit entries and similar: a medium date with a short time, such as "Dec 4, 2026, 3:05 PM". */
const DATE_TIME_DATE_STYLE = "medium";
const DATE_TIME_TIME_STYLE = "short";

export function formatDateTime(epochMs: number): string {
  return new Intl.DateTimeFormat(i18next.language, {
    dateStyle: DATE_TIME_DATE_STYLE,
    timeStyle: DATE_TIME_TIME_STYLE,
  }).format(new Date(epochMs));
}

/** A short list such as "Read tasks, Write comments", for items that are phrases themselves. */
const LIST_STYLE = "short";
const LIST_TYPE = "unit";

export function formatList(items: readonly string[]): string {
  return new Intl.ListFormat(i18next.language, { style: LIST_STYLE, type: LIST_TYPE }).format(
    items,
  );
}

/** A size such as "1.2 GB" in the person's language (features 008 and 015). */
export function formatBytes(bytes: number): string {
  return formatSharedBytes(bytes, i18next.language);
}

/** A count such as "12,345". */
export function formatNumber(n: number): string {
  return new Intl.NumberFormat(i18next.language).format(n);
}
