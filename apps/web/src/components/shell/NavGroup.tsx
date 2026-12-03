/**
 * A collapsible group in the sidebar (feature 005 FR-017, feature 016 FR-011): the Projects group
 * in the main menu and each heading of the Settings menu. Which groups are collapsed is remembered
 * in this browser, for every workspace (feature 016 data-model.md "Browser state").
 */
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronIcon } from "../icons";

/** data-model.md "Browser state": which groups are collapsed, for every workspace. */
export const SIDEBAR_GROUPS_KEY = "ppm.sidebar.groups";

const GROUPS = ["projects", "account", "workspace", "deployment"] as const;
export type SidebarGroup = (typeof GROUPS)[number];
export type CollapsedGroups = Record<SidebarGroup, boolean>;

/**
 * The remembered state. A missing or unreadable value opens every group; fields from before
 * feature 016 (`overview`) are ignored.
 */
export function rememberedGroups(): CollapsedGroups {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) ?? "{}");
    if (parsed && typeof parsed === "object") raw = parsed as Record<string, unknown>;
  } catch {
    // Unreadable: every group starts open.
  }
  return Object.fromEntries(GROUPS.map((g) => [g, raw[g] === true])) as CollapsedGroups;
}

function rememberGroups(collapsed: CollapsedGroups) {
  try {
    localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(collapsed));
  } catch {
    // Not remembering is harmless: the groups start open next time.
  }
}

/** The collapsed state of every group, and a toggle that remembers it. */
export function useCollapsedGroups() {
  const [collapsed, setCollapsed] = useState(rememberedGroups);
  const toggle = (group: SidebarGroup) =>
    setCollapsed((old) => {
      const next = { ...old, [group]: !old[group] };
      rememberGroups(next);
      return next;
    });
  return { collapsed, toggle };
}

export function NavGroup({
  title,
  collapsed,
  onToggle,
  grow = false,
  children,
}: {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  /** The projects list takes the room that's left and scrolls on its own. */
  grow?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const bodyId = useId();
  return (
    <div className={`flex flex-col gap-1 ${grow ? "min-h-0 flex-1" : ""}`}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        aria-label={t(collapsed ? "sidebar.expand" : "sidebar.collapse", { group: title })}
        onClick={onToggle}
        className="flex min-h-7 min-w-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-muted hover:bg-hover hover:text-ink"
      >
        <span className="min-w-0 flex-1 truncate text-left" title={title}>
          {title}
        </span>
        <ChevronIcon size={14} className={`shrink-0 ${collapsed ? "-rotate-90" : ""}`} />
      </button>
      <div id={bodyId} hidden={collapsed} className={grow ? "min-h-0 flex-1 overflow-y-auto" : ""}>
        {children}
      </div>
    </div>
  );
}
