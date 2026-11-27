import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorText, LABEL_CLASS } from "../../../../../../components/ui/field";
import { SettingsSection } from "../../../../../../components/ui/settings-section";
import { ApiError } from "../../../../../../lib/api";
import { patchProject, projectKeys, projectQuery } from "../../../../../../lib/projects";
import { taskKeys } from "../../../../../../lib/tasks";
import { useProjectAccess } from "./route";

/** Project settings (feature 003 FR-004, FR-021): what the board shows. */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  const { canEdit } = useProjectAccess(id);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = project.data?.project.showSubtasksOnBoard ?? false;
  // Shown at once and put back if the save fails (spec FR-009's pattern for settings).
  const [shown, setShown] = useState(saved);
  useEffect(() => setShown(saved), [saved]);
  if (!project.data) return null;
  const p = project.data.project;
  const editable = canEdit && p.archivedAt === null;

  async function toggle(showSubtasksOnBoard: boolean) {
    setBusy(true);
    setError(null);
    setShown(showSubtasksOnBoard);
    try {
      await patchProject(id, p.key, { showSubtasksOnBoard });
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(id) });
      await queryClient.invalidateQueries({ queryKey: taskKeys.project(id, p.key) });
    } catch (e) {
      setShown(!showSubtasksOnBoard);
      setError(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      title={t("projects.boardSettingTitle")}
      description={t("projects.boardSettingIntro")}
    >
      <label className="flex items-start gap-2 text-sm text-ink">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={shown}
          disabled={!editable || busy}
          aria-busy={busy || undefined}
          onChange={(e) => void toggle(e.target.checked)}
        />
        <span className="flex flex-col gap-1">
          <span className={LABEL_CLASS}>{t("projects.showSubtasksLabel")}</span>
          <span className="text-muted">{t("projects.showSubtasksHint")}</span>
        </span>
      </label>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </SettingsSection>
  );
}
