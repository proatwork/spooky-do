/** Shown across an archived workspace, which is read-only for everyone in it (FR-009). */
import { useTranslation } from "react-i18next";

export function ArchivedBanner() {
  const { t } = useTranslation();
  return (
    <p role="status" className="rounded-md bg-notice px-3 py-2 text-sm">
      {t("workspace.archived")}
    </p>
  );
}
