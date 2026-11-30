/**
 * Labelled form controls (Base UI Field; feature 002 FR-011, contracts/ui-contract.md). Controls
 * have a real 1 px border at 3:1 or more, so they stay visible in forced-colours mode, and the
 * global focus ring from styles.css.
 */
import { Field as BaseField } from "@base-ui/react/field";
import type { InputHTMLAttributes, ReactNode } from "react";

/** Shared by inputs, textareas and selects. */
export const CONTROL_CLASS =
  "min-h-9 w-full rounded-md border border-line-strong bg-surface-raised px-3 py-1.5 text-sm text-ink placeholder:text-muted transition-colors duration-150 hover:not-disabled:border-ink disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-danger data-[invalid]:border-danger";

export const LABEL_CLASS = "text-sm font-medium text-ink";

/** An error sentence under a control, announced when it appears. */
export function ErrorText({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p id={id} role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}

/** A labelled input with an optional hint and an inline error. */
export function Field({
  label,
  error,
  hint,
  className = "",
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode;
}) {
  return (
    <BaseField.Root className="flex min-w-0 flex-col gap-1.5" invalid={Boolean(error)}>
      <BaseField.Label className={LABEL_CLASS}>{label}</BaseField.Label>
      <BaseField.Control className={`${CONTROL_CLASS} ${className}`} {...input} />
      {hint ? (
        <BaseField.Description className="text-xs text-muted">{hint}</BaseField.Description>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </BaseField.Root>
  );
}
