/**
 * The task's header actions in the drawer and on the full page (feature 005 contracts/ui-contract.md
 * "Task drawer", "Task full page"): Archive, and "Task actions" with "Move to parent…". Archive
 * stands where Kaneo's Delete does (spec Assumptions).
 *
 * Feature 014 (FR-001–FR-005): the menu also copies the task's link, the task as Markdown and a
 * branch name. Copying is for everyone who can see the task, so the menu shows for Viewers and on
 * archived tasks too. Archive and "Move to parent…" stay with people who can edit.
 */
import { branchName, taskMarkdown } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCopy } from "../../lib/clipboard";
import { labelsQuery } from "../../lib/labels";
import { taskLink } from "../../lib/links";
import type { Column } from "../../lib/projects";
import { type Task, taskKeys } from "../../lib/tasks";
import { ArchiveIcon, MoreIcon } from "../icons";
import { Button } from "../ui/button";
import { Menu, MenuItem } from "../ui/menu";
import { usePriorityLabel } from "../ui/priority";
import { useArchiveTask } from "./ArchiveTask";
import { MoveToParentDialog } from "./MoveToParentDialog";

export function TaskActions({
  workspaceId,
  projectKey,
  task,
  columns,
  editable,
  loading = false,
  onArchived,
  between,
}: {
  workspaceId: string;
  projectKey: string;
  task: Task;
  /** The project's columns, for the status in "Copy as Markdown". */
  columns: readonly Pick<Column, "id" | "name">[];
  /** May archive and move the task; copying needs only seeing it. */
  editable: boolean;
  /** The drawer shows the board's card until the task loads: it has no description yet. */
  loading?: boolean;
  onArchived?: () => void;
  /** The drawer's "Open full page", which sits between Archive and the menu (FR-002). */
  between?: ReactNode;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [movingParent, setMovingParent] = useState(false);
  const archive = useArchiveTask(workspaceId, projectKey, onArchived);
  const labels = useQuery(labelsQuery(workspaceId));
  const priorityName = usePriorityLabel();
  const { copy, status } = useCopy();
  const link = () => taskLink(workspaceId, task.ref);

  function markdown(): string {
    const names = new Map(labels.data?.map((l) => [l.id, l.name]));
    return taskMarkdown(
      {
        ref: task.ref,
        title: task.title,
        url: link(),
        status: columns.find((c) => c.id === task.columnId)?.name ?? null,
        priority: task.priority,
        priorityName: priorityName(task.priority),
        due: task.dueDate,
        labels: task.labelIds.flatMap((id) => names.get(id) ?? []),
        assignees: task.assignees.map((a) => a.name),
        progress: task.progress,
        description: task.description,
      },
      {
        status: t("taskMarkdown.status"),
        priority: t("taskMarkdown.priority"),
        due: t("taskMarkdown.due"),
        labels: t("taskMarkdown.labels"),
        assignees: t("taskMarkdown.assignees"),
        subtasks: (done, total) => t("taskMarkdown.subtasks", { done, total }),
      },
    );
  }

  return (
    <>
      {status}
      {editable ? (
        <Button variant="ghost" size="sm" onClick={() => archive.request(task)}>
          <ArchiveIcon />
          {t("tasks.archiveAction")}
        </Button>
      ) : null}
      {between}
      <Menu
        label={t("board.taskActions")}
        ariaLabel={t("board.taskActions")}
        align="end"
        triggerClassName="min-h-8 px-1.5"
        trigger={<MoreIcon />}
      >
        <MenuItem onClick={() => void copy(link(), t("copy.linkCopied"))}>
          {t("tasks.copyLink")}
        </MenuItem>
        <MenuItem
          // The Markdown needs the description and label names, so it waits for both; if the
          // labels can't load, it copies without them.
          disabled={loading || labels.isPending}
          onClick={() => void copy(markdown(), t("copy.markdownCopied"))}
        >
          {t("tasks.copyMarkdown")}
        </MenuItem>
        <MenuItem
          onClick={() => void copy(branchName(task.ref, task.title), t("copy.branchCopied"))}
        >
          {t("tasks.copyBranch")}
        </MenuItem>
        {editable ? (
          <MenuItem onClick={() => setMovingParent(true)}>{t("tasks.moveToParent")}</MenuItem>
        ) : null}
      </Menu>
      {editable ? archive.dialog : null}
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
