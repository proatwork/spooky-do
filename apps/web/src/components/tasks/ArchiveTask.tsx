/**
 * Archiving a task asks first, saying how many subtasks go with it (feature 003 FR-025; spec
 * Communication). Nothing is deleted; the project's archive can bring it back.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { forgetArchivedBy } from "../../lib/project-live";
import { projectKeys } from "../../lib/projects";
import { archiveTask, type Task, taskKeys } from "../../lib/tasks";
import { ConfirmDialog } from "../ui/confirm-dialog";

export function useArchiveTask(workspaceId: string, projectKey: string, onArchived?: () => void) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [task, setTask] = useState<Task | null>(null);

  const dialog = task ? (
    <ConfirmDialog
      open
      danger
      onOpenChange={(open) => (open ? undefined : setTask(null))}
      title={t("tasks.archiveTitle", { task: task.ref })}
      message={
        task.progress.total > 0
          ? t("tasks.archiveWithSubtasks", { task: task.title, count: task.progress.total })
          : t("tasks.archive", { task: task.title })
      }
      confirmLabel={t("tasks.archiveAction")}
      onConfirm={async () => {
        try {
          await archiveTask(workspaceId, task.ref);
          forgetArchivedBy(workspaceId, task.ref);
        } catch (e) {
          throw new Error(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
        }
        setTask(null);
        await queryClient.invalidateQueries({
          queryKey: taskKeys.project(workspaceId, projectKey),
        });
        await queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
        await queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
        onArchived?.();
      }}
    />
  ) : null;

  return { request: setTask, dialog };
}
