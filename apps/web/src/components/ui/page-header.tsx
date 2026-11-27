/**
 * The top of a page (feature 002 FR-009): its one `h1`, an optional line of context, and at most
 * one primary action on the right.
 */
import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** The page's primary action, if it has one. */
  action?: ReactNode;
  /** Shown under the title, e.g. a status banner. */
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold break-words text-ink">{title}</h1>
          {description ? <p className="max-w-[70ch] text-sm text-muted">{description}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </header>
  );
}

/** A heading for a part of a page, under the page's `h1`. */
export function SectionHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold text-ink">{children}</h2>
      {action}
    </div>
  );
}
