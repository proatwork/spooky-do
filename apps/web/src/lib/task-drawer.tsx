/**
 * The task open in the drawer is the `task` search parameter of a project view (feature 005
 * research R4): `/p/{KEY}/board?task=ONB-4`. Opening pushes it, marked in history state; closing
 * goes back when the drawer was opened in the app, and otherwise replaces the address without
 * `task`, so Back never leaves the app and a reload doesn't reopen a closed drawer.
 */
import { Link, type LinkProps, useNavigate, useRouter } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set on the history entry a drawer was opened into from inside the app. */
    taskDrawer?: boolean;
  }
}

/**
 * The link that opened the drawer, so focus can go back to it on close (FR-006). Safari doesn't
 * focus a link on a mouse click, so "what had focus before" isn't enough there.
 */
let opener: HTMLElement | null = null;

/**
 * Where focus returns when `taskRef`'s drawer closes: the link that opened it, while it's still on
 * screen. A drawer opened from an address has no opener.
 */
export function drawerOpener(taskRef: string): HTMLElement | null {
  const opened = opener?.getAttribute("href")?.endsWith(`task=${encodeURIComponent(taskRef)}`);
  return opener?.isConnected && opened ? opener : null;
}

export interface TaskSearch {
  task?: string;
  /** Feature 010 FR-004: the project views' filter, shared by the board and the list. */
  q?: string;
}

/** `validateSearch` for the project views: a task number, upper-cased, or nothing. */
export function validateTaskSearch(search: Record<string, unknown>): TaskSearch {
  const task = typeof search.task === "string" ? search.task.trim().toUpperCase() : "";
  const q = typeof search.q === "string" ? search.q : "";
  return { ...(task ? { task } : {}), ...(q ? { q } : {}) };
}

/**
 * A link that opens `taskRef` in the drawer over the current view: a real link (`href` is the
 * `?task=` address), so a new tab, middle-click and Enter all work.
 */
export function TaskDrawerLink({
  taskRef,
  children,
  ...props
}: Omit<LinkProps, "to" | "search" | "state" | "children"> & {
  taskRef: string;
  children: ReactNode;
  className?: string;
  draggable?: boolean;
  title?: string;
}) {
  return (
    <Link
      to="."
      search={(prev: Record<string, unknown>) => ({ ...prev, task: taskRef })}
      state={{ taskDrawer: true }}
      {...props}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        opener = e.currentTarget;
      }}
    >
      {children}
    </Link>
  );
}

/** Closes the drawer: Back if the app opened it, else the same view without `task`. */
export function useCloseTaskDrawer() {
  const router = useRouter();
  const navigate = useNavigate();
  return () => {
    if (router.state.location.state.taskDrawer) {
      router.history.back();
      return;
    }
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => {
        const { task: _closed, ...rest } = prev;
        return rest;
      },
      replace: true,
    });
  };
}
