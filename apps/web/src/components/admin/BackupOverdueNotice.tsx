/**
 * The warning every Admin page shows when no backup has completed in 48 hours (feature 015
 * FR-008). Nothing while the list loads or when backups are fine.
 */
import { BACKUP_OVERDUE_MS } from "@ppm/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { backupsQuery } from "../../lib/backups";

export function BackupOverdueNotice({ now = Date.now() }: { now?: number }) {
  const { t } = useTranslation();
  const list = useQuery(backupsQuery);
  if (!list.data) return null;
  const last = list.data.lastCompleteAt;
  if (last !== null && now - last < BACKUP_OVERDUE_MS) return null;
  return (
    <p role="alert" className="mb-4 rounded-md border border-danger px-3 py-2 text-sm text-ink">
      <Link to="/settings/deployment/backups" className="text-ink no-underline hover:underline">
        {t("backups.overdue")}
      </Link>
    </p>
  );
}
