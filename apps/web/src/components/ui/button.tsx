/**
 * The app's button (feature 002 FR-009, FR-011, FR-028; contracts/ui-contract.md). One primary
 * action per page or dialog; everything else is secondary or ghost, and destructive actions use
 * danger. `pending` is the working state for anything that waits on the server: the button keeps
 * its size and focus, announces `aria-busy`, and ignores presses until the answer arrives.
 */
import type { ButtonHTMLAttributes, MouseEvent, Ref } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "md" | "sm";

const BASE =
  "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors duration-150 select-none disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-busy:cursor-progress";

const VARIANTS: Record<ButtonVariant, string> = {
  // The transparent border shows in forced-colours mode, where backgrounds are dropped.
  primary:
    "border border-transparent bg-accent text-accent-ink hover:not-disabled:bg-accent-hover active:not-disabled:bg-accent-hover",
  secondary:
    "border border-line-strong bg-surface-raised text-ink hover:not-disabled:bg-hover active:not-disabled:bg-pressed",
  danger:
    "border border-transparent bg-danger text-danger-ink hover:not-disabled:bg-danger-hover active:not-disabled:bg-danger-hover",
  ghost: "text-ink hover:not-disabled:bg-hover active:not-disabled:bg-pressed",
};

/** Both sizes clear the 24 px minimum target (FR-028). */
const SIZES: Record<ButtonSize, string> = {
  md: "min-h-9 px-3.5 text-sm",
  sm: "min-h-7 px-2.5 text-xs",
};

/** Shared with links styled as buttons. */
export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className = "",
) {
  return `${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
}

export function Button({
  variant = "primary",
  size = "md",
  pending = false,
  className = "",
  type = "button",
  onClick,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  /** React 19 passes `ref` as a prop; it reaches the `<button>` with the rest. */
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Waiting for the server: a spinner covers the label (still its accessible name), keeping the width. */
  pending?: boolean;
}) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (pending) {
      // Also stops a second form submission: implicit submission clicks the submit button.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      data-variant={variant}
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      onClick={handleClick}
      {...props}
    >
      <span className={`inline-flex items-center gap-2 ${pending ? "opacity-0" : ""}`}>
        {children}
      </span>
      {pending ? (
        <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
        </span>
      ) : null}
    </button>
  );
}
