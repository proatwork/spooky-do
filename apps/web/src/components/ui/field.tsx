import { Field as BaseField } from "@base-ui/react/field";
import type { InputHTMLAttributes, ReactNode } from "react";

/** A labelled input with an inline error (Base UI Field). */
export function Field({
  label,
  error,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; error?: string | undefined }) {
  return (
    <BaseField.Root className="flex flex-col gap-1" invalid={Boolean(error)}>
      <BaseField.Label className="text-sm font-medium">{label}</BaseField.Label>
      <BaseField.Control
        className="rounded-md border border-line px-3 py-2 text-sm outline-none focus:border-accent"
        {...input}
      />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </BaseField.Root>
  );
}
