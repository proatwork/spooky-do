import { useTranslation } from "react-i18next";

/**
 * Why a project's board or task can't be changed, if it can't (spec Communication "Archived
 * project", "Viewer"): the archived banner wins over the Viewer note.
 */
export function ReadOnlyNotice({ archived, viewer }: { archived: boolean; viewer: boolean }) {
  const { t } = useTranslation();
  if (archived) {
    return (
      <p
        role="status"
        className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
      >
        {t("projects.archivedBanner")}
      </p>
    );
  }
  return viewer ? <p className="text-sm text-muted">{t("board.viewerNote")}</p> : null;
}
