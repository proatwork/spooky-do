/**
 * Due dates are calendar dates without a time (feature 003 data-model.md `task.due_date`);
 * "overdue" means before today in the person's time zone (spec Edge Cases).
 */
export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isOverdue(dueDate: string | null, done: boolean, now = new Date()): boolean {
  return dueDate !== null && !done && dueDate < todayIso(now);
}

/** "4 Dec" in the person's language, from `YYYY-MM-DD`, without a time-zone shift. */
export function formatDueDate(dueDate: string, locale?: string): string {
  const [y, m, d] = dueDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(
    new Date(y, m - 1, d),
  );
}
