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

export { formatDueDate } from "@ppm/shared";
