/**
 * A sidebar link (feature 002 FR-003). The current page is marked by more than colour: a bar,
 * a tint, bold text and `aria-current="page"`, which TanStack Router sets on the active link.
 */
import { Link, type LinkComponentProps } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const NAV_LINK_CLASS =
  "relative flex min-h-8 min-w-0 items-center gap-2 rounded-lg px-2.5 text-sm text-muted no-underline transition-colors duration-150 hover:bg-hover hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:text-ink aria-[current=page]:font-semibold aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-1.5 aria-[current=page]:before:left-0 aria-[current=page]:before:w-1 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-accent";

export function NavLink({
  children,
  title,
  ...props
}: LinkComponentProps<"a"> & { children: ReactNode; title?: string }) {
  return (
    <Link className={NAV_LINK_CLASS} {...props}>
      <span className="min-w-0 truncate" title={title}>
        {children}
      </span>
    </Link>
  );
}
