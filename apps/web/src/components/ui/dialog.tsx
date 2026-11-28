/**
 * A modal dialog (Base UI Dialog): focus stays inside, Escape closes it, and focus returns to the
 * control that opened it. At most one primary action inside (feature 002 FR-009).
 */
import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { Button } from "./button";

/** Fades only; styles.css removes the transition under reduced motion (FR-026). */
const FADE =
  "transition-opacity duration-150 motion-reduce:transition-none data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

export function Dialog({
  open,
  onOpenChange,
  title,
  size = "md",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** `lg` for a form that needs room, such as the new-task dialog. */
  size?: "md" | "lg";
  children: ReactNode;
}) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={`fixed inset-0 z-50 bg-backdrop ${FADE}`} />
        <BaseDialog.Popup
          className={`fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${size === "lg" ? "max-w-2xl" : "max-w-md"} -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface-raised p-6 text-ink shadow-xl ${FADE}`}
        >
          <BaseDialog.Title className="mb-4 text-xl font-semibold text-ink">
            {title}
          </BaseDialog.Title>
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

/** The row of actions at the bottom of a dialog: secondary first, the one primary last. */
export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex flex-wrap justify-end gap-2">{children}</div>;
}

/**
 * A question that must be answered before going on (Base UI AlertDialog, `role="alertdialog"`):
 * named by its sentence, with the safe choice first and the one that loses work last.
 */
export function AlertDialog({
  open,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <BaseAlertDialog.Root open={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <BaseAlertDialog.Portal>
        <BaseAlertDialog.Backdrop className={`fixed inset-0 z-50 bg-backdrop ${FADE}`} />
        <BaseAlertDialog.Popup
          className={`fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface-raised p-6 text-ink shadow-xl ${FADE}`}
        >
          <BaseAlertDialog.Title className="text-sm text-ink">{message}</BaseAlertDialog.Title>
          <DialogActions>
            <Button variant="secondary" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button variant="danger" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </DialogActions>
        </BaseAlertDialog.Popup>
      </BaseAlertDialog.Portal>
    </BaseAlertDialog.Root>
  );
}
