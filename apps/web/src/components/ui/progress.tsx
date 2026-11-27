/** Subtask progress (feature 003 FR-017): "{done} of {total} done", with a small bar. */
import { useTranslation } from "react-i18next";

export function Progress({ done, total }: { done: number; total: number }) {
  const { t } = useTranslation();
  if (total === 0) return null;
  const percent = Math.round((done / total) * 100);
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <span aria-hidden="true" className="h-1.5 w-12 overflow-hidden rounded-full bg-line">
        <span className="block h-full rounded-full bg-ink" style={{ width: `${percent}%` }} />
      </span>
      {t("tasks.progress", { done, total })}
    </span>
  );
}
