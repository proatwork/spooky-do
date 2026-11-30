/**
 * A five-field cron matcher for plugin schedules (feature 011 research R8): minute, hour,
 * day of month, month and day of week, in UTC. Each field takes `*`, numbers, lists (`1,15`),
 * ranges (`1-5`) and steps (`*\/15`, `0-30/10`). Names (`MON`, `JAN`) and `L`/`W`/`#` aren't
 * supported. Day of week is 0–6 from Sunday; 7 also means Sunday. As in standard cron, when both
 * day of month and day of week are restricted, either one matching is enough.
 */

interface FieldSpec {
  min: number;
  max: number;
}

const FIELDS: readonly FieldSpec[] = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12 },
  { min: 0, max: 7 },
];
const CRON_FIELD_COUNT = FIELDS.length;
const DAY_OF_MONTH = 2;
const DAY_OF_WEEK = 4;
const SUNDAY_ALIAS = 7;
const NUMBER = /^\d+$/;

/** The values a field allows, or null when the field is invalid. */
function parseField(text: string, spec: FieldSpec): Set<number> | null {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const [range, stepText, ...extra] = part.split("/");
    if (range === undefined || extra.length > 0) return null;
    if (stepText !== undefined && !NUMBER.test(stepText)) return null;
    const step = stepText === undefined ? 1 : Number(stepText);
    if (step < 1) return null;
    let from: number;
    let to: number;
    if (range === "*") {
      from = spec.min;
      to = spec.max;
    } else {
      const [a, b, ...more] = range.split("-");
      if (a === undefined || !NUMBER.test(a) || more.length > 0) return null;
      if (b !== undefined && !NUMBER.test(b)) return null;
      from = Number(a);
      to = b === undefined ? (stepText === undefined ? from : spec.max) : Number(b);
    }
    if (from < spec.min || to > spec.max || from > to) return null;
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return values;
}

export interface CronSchedule {
  fields: Set<number>[];
  /** Whether day of month and day of week are restricted (not `*`), for the either-or rule. */
  restrictedDays: { dayOfMonth: boolean; dayOfWeek: boolean };
}

/** The parsed expression, or null when it isn't a valid five-field expression. */
export function parseCron(expression: string): CronSchedule | null {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== CRON_FIELD_COUNT) return null;
  const fields: Set<number>[] = [];
  for (const [i, spec] of FIELDS.entries()) {
    const values = parseField(parts[i] as string, spec);
    if (!values) return null;
    fields.push(values);
  }
  const dow = fields[DAY_OF_WEEK] as Set<number>;
  if (dow.has(SUNDAY_ALIAS)) dow.add(0);
  return {
    fields,
    restrictedDays: {
      dayOfMonth: !(parts[DAY_OF_MONTH] as string).startsWith("*"),
      dayOfWeek: !(parts[DAY_OF_WEEK] as string).startsWith("*"),
    },
  };
}

export function isValidCron(expression: string): boolean {
  return parseCron(expression) !== null;
}

/** Whether the expression matches the UTC minute that `epochMs` falls in. */
export function matchesCron(expression: string, epochMs: number): boolean {
  const schedule = parseCron(expression);
  if (!schedule) return false;
  const d = new Date(epochMs);
  const [minute, hour, dayOfMonth, month, dayOfWeek] = schedule.fields as [
    Set<number>,
    Set<number>,
    Set<number>,
    Set<number>,
    Set<number>,
  ];
  if (!minute.has(d.getUTCMinutes()) || !hour.has(d.getUTCHours())) return false;
  if (!month.has(d.getUTCMonth() + 1)) return false;
  const domOk = dayOfMonth.has(d.getUTCDate());
  const dowOk = dayOfWeek.has(d.getUTCDay());
  const { dayOfMonth: domRestricted, dayOfWeek: dowRestricted } = schedule.restrictedDays;
  if (domRestricted && dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}
