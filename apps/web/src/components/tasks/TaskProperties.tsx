/**
 * A task's status, priority, assignees and due date (feature 005 research R5, R14): one set of
 * editors in two layouts, a row of chips (the drawer and the new-task dialog) and a labelled
 * "Properties" panel (the full page). `TaskPropertyEditors` only shows values and reports choices
 * (the dialog's local mode); `TaskProperties` saves each choice at once and puts it back if the
 * save fails, as feature 003 did.
 */
import { Popover } from "@base-ui/react/popover";
import { isDoneCategory, PRIORITIES, type Priority, type StatusCategory } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { formatDueDate, isOverdue } from "../../lib/due-date";
import { createLabel, labelKeys, labelsOf, labelsQuery, setTaskLabel } from "../../lib/labels";
import { type Column, projectKeys } from "../../lib/projects";
import {
  cacheTask,
  moveTask,
  patchTask,
  setAssignees,
  type Task,
  type TaskDetail,
  taskKeys,
} from "../../lib/tasks";
import { timelineKeys } from "../../lib/timeline";
import { membersQuery, peopleOf } from "../../lib/workspaces";
import { CalendarIcon, PriorityIcon, StatusIcon } from "../icons";
import { LabelChip } from "../labels/LabelChips";
import { LabelPicker } from "../labels/LabelPicker";
import { DatePicker } from "../ui/date-picker";
import { ErrorText } from "../ui/field";
import { Menu, MenuRadioGroup } from "../ui/menu";
import { PeoplePicker, type Person } from "../ui/people-picker";
import { PRIORITY_LEVEL, usePriorityLabel } from "../ui/priority";
import { useCompleteParentGuard } from "./CompleteParent";

export type PropertiesLayout = "chips" | "panel";

export interface PropertyValues {
  columnId: string;
  priority: Priority;
  assignees: Person[];
  dueDate: string | null;
}

/** Quiet, bordered chips, as in Kaneo's drawer and dialog; the panel stretches them to its width. */
const CHIP_CLASS =
  "inline-flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg border border-line bg-surface-raised px-2.5 text-sm font-normal text-ink transition-colors duration-150 hover:border-line-strong hover:bg-hover data-[popup-open]:bg-hover disabled:opacity-55";
const PANEL_CHIP_CLASS =
  "flex min-h-8 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-sm text-ink transition-colors duration-150 hover:bg-hover data-[popup-open]:bg-hover disabled:opacity-55";

export function TaskPropertyEditors({
  layout,
  values,
  columns,
  people,
  disabled = false,
  onStatus,
  onPriority,
  onAssignees,
  onDueDate,
}: {
  layout: PropertiesLayout;
  values: PropertyValues;
  columns: readonly Column[];
  /** Everyone who can be assigned. */
  people: Person[];
  disabled?: boolean;
  onStatus: (columnId: string) => void;
  onPriority: (priority: Priority) => void;
  onAssignees: (people: Person[]) => void;
  onDueDate: (dueDate: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const priorityLabel = usePriorityLabel();
  const chip = layout === "chips" ? CHIP_CLASS : PANEL_CHIP_CLASS;
  const column = columns.find((c) => c.id === values.columnId);
  const category: StatusCategory = column?.category ?? "todo";
  const names = values.assignees.map((p) => p.name).join(", ") || t("tasks.unassigned");
  const overdue = isOverdue(values.dueDate, isDoneCategory(category));
  const dueText = values.dueDate ? formatDueDate(values.dueDate, i18n.language) : null;

  const status = (
    <Menu
      label={t("tasks.statusLabel")}
      ariaLabel={t("taskPage.statusChip", { column: column?.name ?? "" })}
      triggerClassName={chip}
      trigger={
        <>
          <StatusIcon category={category} className="shrink-0 text-muted" />
          <span className="truncate">{column?.name}</span>
        </>
      }
    >
      <MenuRadioGroup
        label={t("tasks.statusLabel")}
        value={values.columnId}
        onValueChange={onStatus}
        closeOnClick
        options={columns.map((c) => ({
          value: c.id,
          label: c.name,
          icon: <StatusIcon category={c.category} />,
        }))}
      />
    </Menu>
  );

  const priority = (
    <Menu
      label={t("tasks.priorityLabel")}
      ariaLabel={t("taskPage.priorityChip", { priority: priorityLabel(values.priority) })}
      triggerClassName={chip}
      trigger={
        <>
          <PriorityIcon level={PRIORITY_LEVEL[values.priority]} className="shrink-0 text-muted" />
          <span className="truncate">{priorityLabel(values.priority)}</span>
        </>
      }
    >
      <MenuRadioGroup<Priority>
        label={t("tasks.priorityLabel")}
        value={values.priority}
        onValueChange={onPriority}
        closeOnClick
        options={PRIORITIES.map((p) => ({
          value: p,
          label: priorityLabel(p),
          icon: <PriorityIcon level={PRIORITY_LEVEL[p]} />,
        }))}
      />
    </Menu>
  );

  const assignees = (
    <PeoplePicker
      label={t("tasks.assigneesLabel")}
      triggerLabel={t("taskPage.assigneesChip", { names })}
      triggerClassName={chip}
      people={people}
      value={values.assignees}
      disabled={disabled}
      onChange={onAssignees}
    />
  );

  const due = (
    <Popover.Root>
      <Popover.Trigger
        // The name holds everything the chip shows, "Overdue" included (WCAG 2.5.3).
        aria-label={t("taskPage.dueDateChip", {
          date: dueText
            ? `${dueText}${overdue ? ` ${t("tasks.overdue")}` : ""}`
            : t("tasks.noDueDate"),
        })}
        className={chip}
      >
        <CalendarIcon className={`shrink-0 ${overdue ? "text-danger" : "text-muted"}`} />
        <span className={`truncate ${overdue ? "font-semibold text-danger" : ""}`}>
          {dueText ?? t("tasks.noDueDate")}
        </span>
        {/* "Overdue" in words, never colour alone (feature 003). */}
        {overdue ? (
          <>
            {" "}
            <span className="font-semibold text-danger">{t("tasks.overdue")}</span>
          </>
        ) : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={4} className="z-50">
          <Popover.Popup className="rounded-lg border border-line bg-surface-raised p-3 text-ink shadow-lg transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0">
            <DatePicker
              label={t("tasks.dueDateLabel")}
              value={values.dueDate}
              onChange={onDueDate}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );

  // Read-only: the same values, as text, so nothing looks clickable that isn't.
  if (disabled) {
    const items: [string, React.ReactNode][] = [
      [t("tasks.statusLabel"), column?.name],
      [t("tasks.priorityLabel"), priorityLabel(values.priority)],
      [t("tasks.assigneesLabel"), names],
      [
        t("tasks.dueDateLabel"),
        dueText ? (
          <>
            {dueText}
            {overdue ? (
              <span className="ml-1.5 font-semibold text-danger">{t("tasks.overdue")}</span>
            ) : null}
          </>
        ) : (
          t("tasks.noDueDate")
        ),
      ],
    ];
    return (
      <dl
        className={
          layout === "chips"
            ? "flex flex-wrap gap-x-4 gap-y-1 text-sm"
            : "grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm"
        }
      >
        {items.map(([label, value]) => (
          <div key={label} className={layout === "chips" ? "flex gap-1.5" : "contents"}>
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    );
  }

  if (layout === "chips") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {status}
        {priority}
        {assignees}
        {due}
      </div>
    );
  }
  const rows: [string, React.ReactNode][] = [
    [t("tasks.statusLabel"), status],
    [t("tasks.priorityLabel"), priority],
    [t("tasks.assigneesLabel"), assignees],
    [t("tasks.dueDateLabel"), due],
  ];
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
      {rows.map(([label, control]) => (
        <div key={label} className="contents">
          <span aria-hidden="true" className="text-sm text-muted">
            {label}
          </span>
          <div className="min-w-0">{control}</div>
        </div>
      ))}
    </div>
  );
}

/** Saves a task as feature 003 did: into every cache that holds it, and into its history. */
export function useStoreTask(workspaceId: string, projectKey: string) {
  const queryClient = useQueryClient();
  return (saved: Task) => {
    cacheTask(queryClient, workspaceId, projectKey, saved);
    // The change is now part of the task's history (feature 004).
    void queryClient.invalidateQueries({ queryKey: timelineKeys.task(workspaceId, saved.ref) });
  };
}

/** The live editors: each choice saves at once and goes back, with 003's message, if it fails. */
export function TaskProperties({
  workspaceId,
  projectKey,
  columns,
  task,
  editable,
  layout,
}: {
  workspaceId: string;
  projectKey: string;
  columns: readonly Column[];
  task: Task;
  editable: boolean;
  layout: PropertiesLayout;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const store = useStoreTask(workspaceId, projectKey);
  const complete = useCompleteParentGuard();
  const members = useQuery({ ...membersQuery(workspaceId), enabled: editable });
  const labels = useQuery(labelsQuery(workspaceId));
  const [error, setError] = useState<string | null>(null);

  const reason = (e: unknown) => (e instanceof ApiError ? e.message : t("tasks.saveFailed"));

  /** Applies at once, reverts on failure. */
  async function apply(change: () => Promise<{ task: Task }>, optimistic: Partial<Task>) {
    setError(null);
    const key = taskKeys.one(workspaceId, task.ref);
    const before = queryClient.getQueryData<TaskDetail>(key);
    queryClient.setQueryData<TaskDetail>(key, (old) =>
      old ? { ...old, task: { ...old.task, ...optimistic } } : old,
    );
    // The card behind the drawer follows at once too.
    cacheTask(queryClient, workspaceId, projectKey, { ...task, ...optimistic });
    try {
      store((await change()).task);
      return true;
    } catch (e) {
      queryClient.setQueryData(key, before);
      cacheTask(queryClient, workspaceId, projectKey, before?.task ?? task);
      setError(reason(e));
      return false;
    }
  }

  async function changeStatus(columnId: string) {
    const column = columns.find((c) => c.id === columnId);
    const saved = await apply(() => moveTask(workspaceId, task.ref, { columnId }), {
      columnId,
      ...(column ? { statusCategory: column.category } : {}),
    });
    if (!saved) return;
    // The task left one column for another, and its ancestors' progress may change: reload.
    await queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, projectKey) });
    await queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
  }

  /** Feature 009 FR-002: a label on or off at once, back if the save fails. */
  function toggleLabel(labelId: string, on: boolean) {
    const labelIds = on
      ? [...new Set([...task.labelIds, labelId])]
      : task.labelIds.filter((id) => id !== labelId);
    void apply(() => setTaskLabel(workspaceId, task.ref, labelId, on), { labelIds }).then(
      (saved) => {
        if (saved) void queryClient.invalidateQueries({ queryKey: labelKeys.all(workspaceId) });
      },
    );
  }

  async function createAndAdd(name: string) {
    setError(null);
    try {
      const { label } = await createLabel(workspaceId, { name });
      queryClient.setQueryData(labelKeys.all(workspaceId), (old: typeof labels.data) =>
        old ? [...old, { ...label, taskCount: 0 }] : old,
      );
      toggleLabel(label.id, true);
    } catch (e) {
      setError(reason(e));
    }
  }

  const taskLabels = labelsOf(task.labelIds, labels.data ?? []);

  const people: Person[] = peopleOf(members.data).map((m) => ({
    userId: m.userId,
    name: m.name,
    image: m.image,
    inWorkspace: true,
  }));

  return (
    <div className="flex flex-col gap-2">
      <TaskPropertyEditors
        layout={layout}
        values={{
          columnId: task.columnId,
          priority: task.priority as Priority,
          assignees: task.assignees,
          dueDate: task.dueDate,
        }}
        columns={columns}
        people={people}
        disabled={!editable}
        onStatus={(columnId) => {
          if (columnId === task.columnId) return;
          complete.guard(
            task,
            columns.find((c) => c.id === columnId),
            () => changeStatus(columnId),
          );
        }}
        onPriority={(priority) =>
          void apply(() => patchTask(workspaceId, task.ref, { priority }), { priority })
        }
        onAssignees={(next) =>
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
        onDueDate={(dueDate) =>
          void apply(() => patchTask(workspaceId, task.ref, { dueDate }), { dueDate })
        }
      />
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted">{t("labels.heading")}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {taskLabels.map((label) => (
            <LabelChip
              key={label.id}
              label={label}
              onRemove={editable ? () => toggleLabel(label.id, false) : undefined}
            />
          ))}
          {editable ? (
            <LabelPicker
              labels={labels.data ?? []}
              value={task.labelIds}
              onToggle={toggleLabel}
              onCreate={(name) => void createAndAdd(name)}
            />
          ) : taskLabels.length === 0 ? (
            <span className="text-sm text-muted">{t("labels.none")}</span>
          ) : null}
        </div>
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {complete.dialog}
    </div>
  );
}
