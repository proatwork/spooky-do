/**
 * The task's header actions in the drawer and on the full page (feature 005 contracts/ui-contract.md
 * "Task drawer", "Task full page"): Archive, and "Task actions" with "Move to parent…". Archive
 * stands where Kaneo's Delete does (spec Assumptions).
 */
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Task, taskKeys } from "../../lib/tasks";
import { ArchiveIcon, MoreIcon } from "../icons";
import { Button } from "../ui/button";
import { Menu, MenuItem } from "../ui/menu";
import { useArchiveTask } from "./ArchiveTask";
import { MoveToParentDialog } from "./MoveToParentDialog";

export function TaskActions({
  workspaceId,
  projectKey,
  task,
  onArchived,
  between,
}: {
  workspaceId: string;
  projectKey: string;
  task: Task;
  onArchived?: () => void;
  /** The drawer's "Open full page", which sits between Archive and the menu (FR-002). */
  between?: ReactNode;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [movingParent, setMovingParent] = useState(false);
  const archive = useArchiveTask(workspaceId, projectKey, onArchived);

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => archive.request(task)}>
        <ArchiveIcon />
        {t("tasks.archiveAction")}
      </Button>
      {between}
      <Menu
        label={t("board.taskActions")}
        ariaLabel={t("board.taskActions")}
        align="end"
        triggerClassName="min-h-8 px-1.5"
        trigger={<MoreIcon />}
      >
        <MenuItem onClick={() => setMovingParent(true)}>{t("tasks.moveToParent")}</MenuItem>
      </Menu>
      {archive.dialog}
      {movingParent ? (
        <MoveToParentDialog
          workspaceId={workspaceId}
          projectKey={projectKey}
          task={task}
          onClose={() => setMovingParent(false)}
          onMoved={() => {
            // Ancestors, progress and positions change across the project.
            void queryClient.invalidateQueries({
              queryKey: taskKeys.project(workspaceId, projectKey),
            });
            void queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
          }}
        />
      ) : null}
    </>
  );
}
