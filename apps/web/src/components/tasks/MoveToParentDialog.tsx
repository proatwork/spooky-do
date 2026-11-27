/**
 * "Move to parent…" (feature 003 FR-018): type the new parent's number, or leave it empty for the
 * top level. The server refuses cycles and anything past 5 levels with a sentence that says why.
 */
import { parseTaskRef } from "@ppm/shared";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { reparentTask, type Task } from "../../lib/tasks";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { Field } from "../ui/field";

export function MoveToParentDialog({
  workspaceId,
  projectKey,
  task,
  onClose,
  onMoved,
}: {
  workspaceId: string;
  projectKey: string;
  task: Task;
  onClose: () => void;
  onMoved: (task: Task) => void;
}) {
  const { t } = useTranslation();
  const current = task.ancestors.at(-1)?.ref ?? "";
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const example = `${projectKey}-1`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    const parsed = trimmed ? parseTaskRef(trimmed) : null;
    if (trimmed && (!parsed || parsed.key !== projectKey.toUpperCase())) {
      setError(t("tasks.parentRefInvalid", { example }));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { task: moved } = await reparentTask(
        workspaceId,
        task.ref,
        parsed ? trimmed.toUpperCase() : null,
      );
      onMoved(moved);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("tasks.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t("tasks.moveToParentTitle", { task: task.ref })}
    >
      <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
        <Field
          label={t("tasks.parentRefLabel")}
          value={value}
          autoComplete="off"
          spellCheck={false}
          className="font-mono uppercase"
          hint={t("tasks.parentRefHint", { example, task: task.ref })}
          error={error}
          onChange={(e) => setValue(e.target.value)}
        />
        <DialogActions>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" pending={busy}>
            {t("board.move")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
