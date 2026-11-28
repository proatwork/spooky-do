/**
 * When digests are due (feature 007 research R3, R4): the next 08:00 in a person's time zone,
 * every day or on Mondays, with `Intl` offsets and no date library.
 *
 * A local time that doesn't exist (the clock jumps over it) moves forward by the jump; one that
 * happens twice (the clock goes back) takes the first, as Temporal's "compatible" choice does.
 */
import { DIGEST_HOUR, DIGEST_WEEKDAY, type DigestFrequency } from "./email";

const DAY_MS = 24 * 60 * 60_000;
const UTC = "UTC";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function localParts(at: number, timeZone: string): LocalParts {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(at)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year as number,
    month: parts.month as number,
    day: parts.day as number,
    hour: parts.hour as number,
    minute: parts.minute as number,
  };
}

/** The zone's offset from UTC at an instant, in ms (positive east of Greenwich). */
function offsetAt(at: number, timeZone: string): number {
  const p = localParts(at, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(at / 60_000) * 60_000;
}

/** The instant a local wall-clock time happens in a zone (see the module comment for gaps). */
export function zonedTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  timeZone: string,
): number {
  const wall = Date.UTC(year, month - 1, day, hour);
  const offsets = [offsetAt(wall - DAY_MS, timeZone), offsetAt(wall + DAY_MS, timeZone)];
  const valid = offsets.map((o) => wall - o).filter((t, i) => offsetAt(t, timeZone) === offsets[i]);
  if (valid.length > 0) return Math.min(...valid);
  // In a gap: the offset from before the jump lands after it, moved forward by the jump.
  return wall - (offsets[0] as number);
}

/** The local calendar date of an instant, as `YYYY-MM-DD`. */
export function localDate(at: number, timeZone: string | null): string {
  const p = localParts(at, timeZone ?? UTC);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * The next scheduled digest strictly after `after`, or null when digests are off. A null time
 * zone means UTC (spec FR-010).
 */
export function nextDigestDue(
  frequency: DigestFrequency,
  timeZone: string | null,
  after: number,
): number | null {
  if (frequency === "off") return null;
  const zone = timeZone ?? UTC;
  const today = localParts(after, zone);
  // A week and a day covers every Monday, even when today's 08:00 has passed.
  for (let i = 0; i <= 8; i++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    if (frequency === "weekly" && date.getUTCDay() !== DIGEST_WEEKDAY) continue;
    const at = zonedTime(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      DIGEST_HOUR,
      zone,
    );
    if (at > after) return at;
  }
  throw new Error("No digest time within 9 days");
}

/** The period a digest covers, from its scheduled time (research R4). */
export function periodFor(
  frequency: Exclude<DigestFrequency, "off">,
  dueAt: number,
): { start: number; end: number } {
  return { start: dueAt - (frequency === "weekly" ? 7 : 1) * DAY_MS, end: dueAt };
}

/** One key per person and period, e.g. `daily:2026-11-30` (data-model.md `email_delivery.period_key`). */
export function periodKey(
  frequency: Exclude<DigestFrequency, "off">,
  dueAt: number,
  timeZone: string | null,
): string {
  return `${frequency}:${localDate(dueAt, timeZone)}`;
}
