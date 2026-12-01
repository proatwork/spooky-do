import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { PublicLinkSection } from "../../../../../../components/projects/PublicLinkSection";
import { Button } from "../../../../../../components/ui/button";
import { ConfirmDialog } from "../../../../../../components/ui/confirm-dialog";
import { ErrorText, LABEL_CLASS } from "../../../../../../components/ui/field";
import { SettingsSection } from "../../../../../../components/ui/settings-section";
import { ProjectWorkflow } from "../../../../../../components/workflows/ProjectWorkflow";
import { ApiError } from "../../../../../../lib/api";
import {
  patchProject,
  projectKeys,
  projectQuery,
  setProjectArchived,
} from "../../../../../../lib/projects";
import { taskKeys } from "../../../../../../lib/tasks";
import { useProjectAccess } from "./route";

/**
 * Project settings (feature 003 FR-004, FR-005, FR-021): what the board shows, the project's
 * workflow (feature 009 FR-020), its public link (feature 014), and, for workspace admins,
 * archiving the project.
 */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  const { canEdit, isAdmin } = useProjectAccess(id);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const saved = project.data?.project.showSubtasksOnBoard ?? false;
  // Shown at once and put back if the save fails.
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

  async function archive(archived: boolean) {
    await setProjectArchived(id, p.key, archived);
    await queryClient.invalidateQueries({ queryKey: projectKeys.all(id) });
    await queryClient.invalidateQueries({ queryKey: ["task", id] });
  }

  async function restore() {
    setRestoring(true);
    setArchiveError(null);
    try {
      await archive(false);
    } catch (e) {
      setArchiveError(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="flex flex-col">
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
      <ProjectWorkflow workspaceId={id} data={project.data} isAdmin={isAdmin} />
      <PublicLinkSection
        workspaceId={id}
        projectKey={p.key}
        isAdmin={isAdmin}
        archived={p.archivedAt !== null}
      />
      {isAdmin ? (
        <SettingsSection
          title={t("projects.archiveSectionTitle")}
          description={t("projects.archiveSectionIntro")}
        >
          <div className="flex flex-col items-start gap-2">
            {p.archivedAt === null ? (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                {t("projects.archiveProject")}
              </Button>
            ) : (
              <Button variant="secondary" pending={restoring} onClick={restore}>
                {t("projects.restoreProject")}
              </Button>
            )}
            {archiveError ? <ErrorText>{archiveError}</ErrorText> : null}
          </div>
          <ConfirmDialog
            open={confirming}
            danger
            onOpenChange={setConfirming}
            title={t("projects.archiveTitle", { project: p.name })}
            message={t("projects.archiveConfirm", {
              project: p.name,
              count: project.data.taskCount,
            })}
            confirmLabel={t("projects.archiveProject")}
            onConfirm={async () => {
              try {
                await archive(true);
              } catch (e) {
                throw new Error(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
              }
            }}
          />
        </SettingsSection>
      ) : null}
    </div>
  );
}
