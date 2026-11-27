/**
 * Asks before a parent with open subtasks moves to a done column (feature 003 FR-019). Subtasks
 * never change on their own; only the parent moves.
 */
import { isDoneCategory } from "@ppm/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Column } from "../../lib/projects";
import { openDescendants, type Task } from "../../lib/tasks";
import { ConfirmDialog } from "../ui/confirm-dialog";

interface Pending {
  task: Task;
  column: Column;
  run: () => Promise<void>;
}

/** `guard(task, column, run)` runs the move at once, or after the person confirms. */
export function useCompleteParentGuard() {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Pending | null>(null);

  function guard(task: Task, column: Column | undefined, run: () => Promise<void>) {
    const open = openDescendants(task);
    const finishing =
      column !== undefined &&
      isDoneCategory(column.category) &&
      !isDoneCategory(task.statusCategory);
    if (finishing && open > 0) setPending({ task, column, run });
    else void run();
  }

  const dialog = pending ? (
    <ConfirmDialog
      open
      onOpenChange={(open) => (open ? undefined : setPending(null))}
      title={t("tasks.completeParentTitle", { task: pending.task.ref })}
      message={t("tasks.completeParent", {
        task: pending.task.title,
        count: openDescendants(pending.task),
        column: pending.column.name,
      })}
      confirmLabel={t("tasks.moveAnyway")}
      onConfirm={async () => {
        const run = pending.run;
        setPending(null);
        await run();
      }}
    />
  ) : null;

  return { guard, dialog };
}
