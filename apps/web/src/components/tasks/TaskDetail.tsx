/**
 * One task, every field edited in place (feature 003 User Story 2; contracts/ui-contract.md "Task
 * detail"): the path of ancestors, the title as the page's `h1`, the description, and status,
 * assignees, priority and due date. Each change saves on its own and goes back if it fails.
 * Below them, the task's Activity: its comments and history (feature 004).
 */
import type { Priority } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { useWorkspace } from "../../lib/me";
import { useArchivedBy } from "../../lib/project-live";
import { type Column, type Project, projectKeys } from "../../lib/projects";
import {
  cacheTask,
  moveTask,
  patchTask,
  setAssignees,
  type Task,
  type TaskDetail as TaskDetailData,
  type TaskPatch,
  taskKeys,
} from "../../lib/tasks";
import { timelineKeys } from "../../lib/timeline";
import { membersQuery } from "../../lib/workspaces";
import { Button } from "../ui/button";
import { DatePicker } from "../ui/date-picker";
import { ErrorText } from "../ui/field";
import { InlineMarkdown } from "../ui/inline-markdown";
import { InlineText } from "../ui/inline-text";
import { PeoplePicker, type Person } from "../ui/people-picker";
import { PrioritySelect } from "../ui/priority";
import { Select } from "../ui/select";
import { useArchiveTask } from "./ArchiveTask";
import { useCompleteParentGuard } from "./CompleteParent";
import { MoveToParentDialog } from "./MoveToParentDialog";
import { Subtasks } from "./Subtasks";
import { DueDate } from "./TaskCard";
import { type ClosedReason, Timeline } from "./Timeline";

export function TaskDetail({
  workspaceId,
  project,
  columns,
  data,
  canEdit,
  isAdmin = false,
}: {
  workspaceId: string;
  project: Project;
  columns: Column[];
  data: TaskDetailData;
  canEdit: boolean;
  /** A workspace or deployment admin, who may delete anyone's comment (feature 004 FR-004). */
  isAdmin?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const members = useQuery({ ...membersQuery(workspaceId), enabled: canEdit });
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [movingParent, setMovingParent] = useState(false);
  const complete = useCompleteParentGuard();
  const navigate = useNavigate();
  const archive = useArchiveTask(workspaceId, project.key, () =>
    navigate({ to: "/workspace/$id/p/$key", params: { id: workspaceId, key: project.key } }),
  );
  const { task } = data;
  const archivedByName = useArchivedBy(workspaceId, [
    task.ref,
    ...task.ancestors.map((a) => a.ref),
  ]);
  const editable = canEdit && !data.projectArchived && task.archivedAt === null;
  const { workspace } = useWorkspace(workspaceId);
  // Why comments are closed, if they are (feature 004 FR-006).
  const closed: ClosedReason = workspace?.archived
    ? "workspace"
    : workspace?.role === "viewer" || !canEdit
      ? "viewer"
      : data.projectArchived
        ? "project"
        : task.archivedAt !== null
          ? "task"
          : null;

  const reason = (e: unknown) => (e instanceof ApiError ? e.message : t("tasks.saveFailed"));
  const store = (saved: Task) => {
    cacheTask(queryClient, workspaceId, project.key, saved);
    // The change is now part of the task's history (feature 004).
    void queryClient.invalidateQueries({ queryKey: timelineKeys.task(workspaceId, saved.ref) });
  };

  async function save(patch: TaskPatch) {
    const { task: saved } = await patchTask(workspaceId, task.ref, patch).catch((e: unknown) => {
      throw new Error(reason(e));
    });
    store(saved);
  }

  /** For the selects, which can't hold their own error: apply at once, revert on failure. */
  async function apply(change: () => Promise<{ task: Task }>, optimistic: Partial<Task>) {
    setFieldError(null);
    const before = queryClient.getQueryData<TaskDetailData>(taskKeys.one(workspaceId, task.ref));
    queryClient.setQueryData<TaskDetailData>(taskKeys.one(workspaceId, task.ref), (old) =>
      old ? { ...old, task: { ...old.task, ...optimistic } } : old,
    );
    try {
      store((await change()).task);
    } catch (e) {
      queryClient.setQueryData(taskKeys.one(workspaceId, task.ref), before);
      setFieldError(reason(e));
    }
  }

  async function changeStatus(columnId: string) {
    const column = columns.find((c) => c.id === columnId);
    await apply(() => moveTask(workspaceId, task.ref, { columnId }), {
      columnId,
      ...(column ? { statusCategory: column.category } : {}),
    });
    // The task left one column for another, and its ancestors' progress may change: reload.
    await queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, project.key) });
    await queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
  }

  const people: Person[] = (members.data ?? []).map((m) => ({
    userId: m.userId,
    name: m.name,
    image: m.image,
    inWorkspace: true,
  }));

  return (
    <article className="flex min-w-0 flex-col gap-6">
      <nav aria-label={t("tasks.path")} className="text-sm">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted">
          <li>
            <Link
              to="/workspace/$id/p/$key"
              params={{ id: workspaceId, key: project.key }}
              className="text-accent underline"
            >
              {project.name}
            </Link>
          </li>
          {task.ancestors.map((a) => (
            <li key={a.id} className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden="true">›</span>
              <Link
                to="/workspace/$id/t/$ref"
                params={{ id: workspaceId, ref: a.ref }}
                className="min-w-0 truncate text-accent underline"
                title={a.title}
              >
                {a.title}
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      {archivedByName && task.archivedAt !== null ? (
        <p
          role="status"
          className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          {t("tasks.archivedBy", { person: archivedByName })}
        </p>
      ) : null}
      <header className="flex flex-col gap-1">
        <span className="font-mono text-sm text-muted">{task.ref}</span>
        <InlineText
          label={t("tasks.titleLabel")}
          value={task.title}
          maxLength={300}
          readOnly={!editable}
          onSave={(title) => save({ title })}
          display={(v) => <h1 className="text-2xl font-semibold break-words text-ink">{v}</h1>}
        />
      </header>

      {/* On narrow screens the task's fields come before its Activity, which can be long. */}
      <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col gap-8">
          <InlineMarkdown
            label={t("tasks.descriptionLabel")}
            value={task.description ?? ""}
            maxLength={50_000}
            readOnly={!editable}
            onSave={(description) => save({ description })}
          />
          <Subtasks
            workspaceId={workspaceId}
            projectKey={project.key}
            task={task}
            columns={columns}
            editable={editable}
          />
        </div>
        <aside className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Select
            label={t("tasks.statusLabel")}
            value={task.columnId}
            disabled={!editable}
            onChange={(e) => {
              const columnId = e.target.value;
              complete.guard(
                task,
                columns.find((c) => c.id === columnId),
                () => changeStatus(columnId),
              );
            }}
          >
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <PeoplePicker
            label={t("tasks.assigneesLabel")}
            people={people}
            value={task.assignees}
            disabled={!editable}
            onChange={(next) =>
              void apply(
                () =>
                  setAssignees(
                    workspaceId,
                    task.ref,
                    next.map((p) => p.userId),
                  ),
                { assignees: next },
              )
            }
          />
          <PrioritySelect
            value={task.priority as Priority}
            disabled={!editable}
            onChange={(priority) =>
              void apply(() => patchTask(workspaceId, task.ref, { priority }), { priority })
            }
          />
          <div className="flex flex-col gap-1">
            <DatePicker
              label={t("tasks.dueDateLabel")}
              value={task.dueDate}
              disabled={!editable}
              onChange={(dueDate) =>
                void apply(() => patchTask(workspaceId, task.ref, { dueDate }), { dueDate })
              }
            />
            <DueDate task={task} />
          </div>
          {editable ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setMovingParent(true)}>
                {t("tasks.moveToParent")}
              </Button>
              <Button variant="secondary" onClick={() => archive.request(task)}>
                {t("tasks.archiveAction")}
              </Button>
            </div>
          ) : null}
          {fieldError ? <ErrorText>{fieldError}</ErrorText> : null}
        </aside>
        <div className="min-w-0 lg:col-start-1">
          <Timeline
            // A fresh composer per task: a draft never follows the person to another task.
            key={task.ref}
            workspaceId={workspaceId}
            projectKey={project.key}
            taskRef={task.ref}
            columns={columns}
            closed={closed}
            isAdmin={isAdmin}
          />
        </div>
      </div>
      {complete.dialog}
      {archive.dialog}
      {movingParent ? (
        <MoveToParentDialog
          workspaceId={workspaceId}
          projectKey={project.key}
          task={task}
          onClose={() => setMovingParent(false)}
          onMoved={() => {
            // Ancestors, progress and positions change across the project.
            void queryClient.invalidateQueries({
              queryKey: taskKeys.project(workspaceId, project.key),
            });
            void queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
          }}
        />
      ) : null}
    </article>
  );
}
