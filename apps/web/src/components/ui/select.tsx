/**
 * A styled native select (feature 002 FR-011). Native, so it keeps the platform's keyboard and
 * screen-reader behaviour and 001's `selectOption` tests.
 */
import { type ReactNode, type SelectHTMLAttributes, useId } from "react";
import { ChevronIcon } from "../icons";
import { CONTROL_CLASS, LABEL_CLASS } from "./field";

export function Select({
  label,
  hideLabel = false,
  className = "",
  children,
  id: givenId,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode;
  /** Keeps the label for screen readers only, e.g. in a list row. */
  hideLabel?: boolean;
}) {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? "sr-only" : LABEL_CLASS}>
        {label}
      </label>
      <div className="relative">
        <select id={id} className={`${CONTROL_CLASS} appearance-none pr-8 ${className}`} {...props}>
          {children}
        </select>
        <ChevronIcon className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted" />
      </div>
    </div>
  );
}
