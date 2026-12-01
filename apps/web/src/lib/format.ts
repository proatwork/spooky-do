/** Locale-aware formatting for user-facing values (constitution XIII). */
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

/** Decimal units, as D1's limits are stated ("10 GB"). */
const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
const BYTES_PER_UNIT = 1000;

/** A size such as "1.2 GB" (feature 015). */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT;
    unit++;
  }
  return new Intl.NumberFormat(i18next.language, {
    style: "unit",
    unit: BYTE_UNITS[unit],
    unitDisplay: "short",
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
}

/** A count such as "12,345". */
export function formatNumber(n: number): string {
  return new Intl.NumberFormat(i18next.language).format(n);
}
