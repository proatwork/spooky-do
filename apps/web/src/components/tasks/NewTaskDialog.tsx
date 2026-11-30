/**
 * The new-task dialog (feature 005 User Story 2; contracts/ui-contract.md "New-task dialog"):
 * opened from a column's "+", it creates a task with its title, description, status, priority,
 * assignees and due date in one write, at the top of its column. "Create more" keeps the dialog
 * open for the next task with the properties kept; leaving with typed text asks first.
 */
import { MAX_TASK_DESCRIPTION_LENGTH, MAX_TASK_TITLE_LENGTH, type Priority } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { type Column, type Project, projectKeys } from "../../lib/projects";
import { createTaskAtTop } from "../../lib/tasks";
import { membersQuery, peopleOf } from "../../lib/workspaces";
import { Button } from "../ui/button";
import { AlertDialog, Dialog, DialogActions } from "../ui/dialog";
import { CONTROL_CLASS, ErrorText, LABEL_CLASS } from "../ui/field";
import type { Person } from "../ui/people-picker";
import { type PropertyValues, TaskPropertyEditors } from "./TaskProperties";

/** data-model.md "Browser state": `"1"` while "Create more" is ticked, absent otherwise. */
export const CREATE_MORE_KEY = "ppm.newTask.createMore";

function rememberedCreateMore(): boolean {
  try {
    return localStorage.getItem(CREATE_MORE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberCreateMore(on: boolean) {
  try {
    if (on) localStorage.setItem(CREATE_MORE_KEY, "1");
    else localStorage.removeItem(CREATE_MORE_KEY);
  } catch {
    // Not remembering is harmless: the box starts unticked next time.
  }
}

type TitleProblem = "missing" | "tooLong" | null;

export function NewTaskDialog({
  workspaceId,
  project,
  columns,
  column,
  onClose,
}: {
  workspaceId: string;
  project: Project;
  columns: readonly Column[];
  /** The column whose "+" opened the dialog: the new task's status to start with. */
  column: Column;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const members = useQuery(membersQuery(workspaceId));
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [values, setValues] = useState<PropertyValues>({
    columnId: column.id,
    priority: "none",
    assignees: [],
    dueDate: null,
  });
  const [createMore, setCreateMore] = useState(rememberedCreateMore);
  const [problem, setProblem] = useState<TitleProblem>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const people: Person[] = peopleOf(members.data).map((m) => ({
    userId: m.userId,
    name: m.name,
    image: m.image,
    inWorkspace: true,
  }));
  const typed = title.trim() !== "" || description.trim() !== "";

  function leave() {
    // A save on its way would still create the task after a discard: stay until it's done.
    if (busy) return;
    if (typed) setDiscarding(true);
    else onClose();
  }

  function titleProblem(value: string): TitleProblem {
    const trimmed = value.trim();
    if (!trimmed) return "missing";
    return trimmed.length > MAX_TASK_TITLE_LENGTH ? "tooLong" : null;
  }

  async function create(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    const found = titleProblem(title);
    setProblem(found);
    setCreated(null);
    setError(null);
    if (found) {
      titleRef.current?.focus();
      return;
    }
    const target = columns.find((c) => c.id === values.columnId) ?? column;
    setBusy(true);
    try {
      const task = await createTaskAtTop(
        queryClient,
        workspaceId,
        project.key,
        {
          title: title.trim(),
          columnId: target.id,
          ...(description.trim() ? { description } : {}),
          ...(values.priority !== "none" ? { priority: values.priority } : {}),
          ...(values.dueDate ? { dueDate: values.dueDate } : {}),
          ...(values.assignees.length
            ? { assigneeIds: values.assignees.map((p) => p.userId) }
            : {}),
        },
        { statusCategory: target.category, assignees: values.assignees },
      );
      // The project list's open-task counts change.
      void queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
      if (!createMore) {
        onClose();
        return;
      }
      // Ready for the next one: the properties stay, the words go (FR-011).
      setTitle("");
      setDescription("");
      setCreated(task.ref);
      titleRef.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("tasks.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void create();
    }
  }

  const problemText =
    problem === "missing"
      ? t("newTask.titleRequired")
      : problem === "tooLong"
        ? t("newTask.titleTooLong", { max: MAX_TASK_TITLE_LENGTH })
        : null;

  return (
    <>
      <Dialog
        open
        size="lg"
        onOpenChange={(open) => (open ? undefined : leave())}
        title={t("newTask.heading", { key: project.key })}
      >
        <form onSubmit={create} onKeyDown={onKeyDown} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-title`} className="sr-only">
              {t("newTask.titleLabel")}
            </label>
            <input
              ref={titleRef}
              id={`${id}-title`}
              value={title}
              placeholder={t("newTask.titleLabel")}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${id}-problem` : undefined}
              onChange={(e) => {
                setTitle(e.target.value);
                if (problem) setProblem(null);
              }}
              className="w-full border-0 bg-transparent px-0 text-xl font-semibold text-ink placeholder:text-muted"
            />
            {problemText ? (
              <div id={`${id}-problem`}>
                <ErrorText>{problemText}</ErrorText>
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-description`} className={LABEL_CLASS}>
              {t("tasks.descriptionLabel")}
            </label>
            <textarea
              id={`${id}-description`}
              rows={4}
              value={description}
              maxLength={MAX_TASK_DESCRIPTION_LENGTH}
              placeholder={t("newTask.descriptionPlaceholder")}
              onChange={(e) => setDescription(e.target.value)}
              className={`${CONTROL_CLASS} min-h-24`}
            />
          </div>
          <TaskPropertyEditors
            layout="chips"
            values={values}
            columns={columns}
            people={people}
            onStatus={(columnId) => setValues((v) => ({ ...v, columnId }))}
            onPriority={(priority: Priority) => setValues((v) => ({ ...v, priority }))}
            onAssignees={(assignees) => setValues((v) => ({ ...v, assignees }))}
            onDueDate={(dueDate) => setValues((v) => ({ ...v, dueDate }))}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <p role="status" className="text-sm text-muted empty:hidden">
            {created ? t("newTask.created", { ref: created }) : ""}
          </p>
          <DialogActions>
            <label className="mr-auto inline-flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={createMore}
                onChange={(e) => {
                  setCreateMore(e.target.checked);
                  rememberCreateMore(e.target.checked);
                }}
              />
              {t("newTask.createMore")}
            </label>
            <Button variant="secondary" onClick={leave} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={busy}>
              {t("newTask.create")}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
      <AlertDialog
        open={discarding}
        message={t("newTask.discardConfirm")}
        confirmLabel={t("newTask.discard")}
        cancelLabel={t("newTask.keepEditing")}
        onConfirm={() => {
          setDiscarding(false);
          onClose();
        }}
        onCancel={() => {
          setDiscarding(false);
          titleRef.current?.focus();
        }}
      />
    </>
  );
}
