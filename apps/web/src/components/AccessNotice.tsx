/**
 * Live notices about access changes on screens open at the time (spec Communication: removed
 * from a workspace, role changed, workspace archived). Nothing is shown later for missed ones.
 */
import { useTranslation } from "react-i18next";
import type { LiveNotice, ShownNotice } from "../lib/live";
import { useRoleLabel } from "../lib/workspaces";
import { Button } from "./ui/button";

function useNoticeText(): (notice: LiveNotice) => string {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  return (notice) => {
    switch (notice.kind) {
      case "removed":
        return t("access.removed", { workspace: notice.workspace, admin: notice.admin });
      case "roleChanged":
        return t("access.roleChanged", {
          workspace: notice.workspace,
          role: roleLabel(notice.role),
        });
      case "archived":
        return t("access.archived", { workspace: notice.workspace });
    }
  };
}

export function AccessNotice({
  notices,
  onDismiss,
}: {
  notices: ShownNotice[];
  onDismiss: (id: number) => void;
}) {
  const { t } = useTranslation();
  const text = useNoticeText();
  if (notices.length === 0) return null;
  return (
    <section aria-label={t("access.noticesLabel")} className="mb-4 flex flex-col gap-2">
      {notices.map(({ id, notice }) => (
        <div
          key={id}
          role="status"
          className="flex items-start justify-between gap-3 rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          <p className="min-w-0 break-words">{text(notice)}</p>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onDismiss(id)}>
            {t("common.dismiss")}
          </Button>
        </div>
      ))}
    </section>
  );
}
