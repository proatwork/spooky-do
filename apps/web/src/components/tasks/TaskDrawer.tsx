/**
 * The task drawer (feature 005 User Story 1; contracts/ui-contract.md "Task drawer"): the task
 * opened from a card, a list row or an Activity entry, from the right over that view. The header
 * holds the task number, Archive, "Open full page", "Task actions" and "Close task"; then the
 * property chips and the task body shared with the full page.
 */
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { drawerOpener, useCloseTaskDrawer } from "../../lib/task-drawer";
import { useTaskSurface } from "../../lib/task-surface";
import { ExpandIcon } from "../icons";
import { ReadOnlyNotice } from "../projects/ReadOnlyNotice";
import { buttonClass } from "../ui/button";
import { SidePanel, SidePanelClose } from "../ui/drawer";
import { ErrorState, Skeleton } from "../ui/states";
import { FollowButton } from "./FollowButton";
import { TaskActions } from "./TaskActions";
import { TaskDetail } from "./TaskDetail";
import { TaskProperties } from "./TaskProperties";

export function TaskDrawer({
  workspaceId,
  projectKey,
  taskRef,
  onNotFound,
}: {
  workspaceId: string;
  /** The view's project; only its own tasks open here. */
  projectKey: string;
  /** The `task` search parameter; the drawer is open while it's set. */
  taskRef: string | undefined;
  /** The task can't be seen: the view shows the not-found notice instead (research R4). */
  onNotFound: (ref: string) => void;
}) {
  const close = useCloseTaskDrawer();
  // While the drawer slides out, it keeps showing the task it had.
  const [shown, setShown] = useState(taskRef);
  useEffect(() => {
    if (taskRef) setShown(taskRef);
  }, [taskRef]);
  const ref = taskRef ?? shown;

  return ref ? (
    <DrawerContent
      key={ref}
      workspaceId={workspaceId}
      projectKey={projectKey}
      taskRef={ref}
      open={Boolean(taskRef)}
      onClose={close}
      onNotFound={onNotFound}
    />
  ) : null;
}

function DrawerContent({
  workspaceId,
  projectKey,
  taskRef,
  open,
  onClose,
  onNotFound,
}: {
  workspaceId: string;
  projectKey: string;
  taskRef: string;
  open: boolean;
  onClose: () => void;
  onNotFound: (ref: string) => void;
}) {
  const { t } = useTranslation();
  // Once closed, the drawer stops watching its task: live changes no longer refetch it.
  const surface = useTaskSurface(workspaceId, taskRef, { projectKey, active: open });
  const { task, project, canEdit, isAdmin, isViewer, notFound, placeholder } = surface;

  useEffect(() => {
    if (open && notFound) onNotFound(taskRef);
  }, [open, notFound, onNotFound, taskRef]);
  if (notFound) return null;

  const data = task.data;
  // The cached card shows at once, read-only: a change made before the task itself has loaded
  // couldn't be shown in the drawer and could be overwritten by the load.
  const editable =
    canEdit &&
    !placeholder &&
    data !== undefined &&
    !data.projectArchived &&
    data.task.archivedAt === null;

  let body: React.ReactNode;
  if (surface.failed) {
    body = (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={surface.retry}
        retrying={surface.retrying}
      />
    );
  } else if (!data || !project.data) {
    body = <Skeleton rows={5} />;
  } else {
    body = (
      <div className="flex flex-col gap-5">
        <ReadOnlyNotice archived={data.projectArchived} viewer={isViewer} />
        <TaskProperties
          workspaceId={workspaceId}
          projectKey={project.data.project.key}
          columns={project.data.columns}
          task={data.task}
          editable={editable}
          layout="chips"
        />
        <TaskDetail
          workspaceId={workspaceId}
          project={project.data.project}
          columns={project.data.columns}
          data={data}
          canEdit={canEdit}
          isAdmin={isAdmin}
          headingLevel={2}
          layout="drawer"
          placeholder={placeholder}
        />
      </div>
    );
  }

  const expand = (
    <Link
      to="/workspace/$id/t/$ref"
      params={{ id: workspaceId, ref: taskRef }}
      aria-label={t("drawer.openFullPage")}
      title={t("drawer.openFullPage")}
      className={buttonClass("ghost", "md", "px-2")}
    >
      <ExpandIcon />
    </Link>
  );

  return (
    <SidePanel
      open={open}
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={data?.task.title ?? taskRef}
      finalFocus={() => drawerOpener(taskRef)}
    >
      <header className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line px-4">
        <span className="font-mono text-sm text-muted">{taskRef}</span>
        <div className="ml-auto flex items-center gap-1">
          {data ? (
            <FollowButton
              workspaceId={workspaceId}
              taskRef={taskRef}
              following={data.following}
              disabled={placeholder}
            />
          ) : null}
          {data && project.data ? (
            <TaskActions
              workspaceId={workspaceId}
              projectKey={project.data.project.key}
              task={data.task}
              columns={project.data.columns}
              editable={editable}
              loading={placeholder}
              onArchived={onClose}
              between={expand}
            />
          ) : (
            expand
          )}
          <SidePanelClose label={t("drawer.close")} />
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-6">{body}</div>
    </SidePanel>
  );
}
