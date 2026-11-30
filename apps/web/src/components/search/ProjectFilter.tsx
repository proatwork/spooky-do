/**
 * The board's and list's filter (feature 010 User Story 2, FR-002, FR-004): what's typed settles
 * into the address as `?q=`, so a reload or a shared link shows the same filtered view, and both
 * views read it from there.
 */
import { PRIORITIES } from "@ppm/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { labelsQuery } from "../../lib/labels";
import type { Column } from "../../lib/projects";
import { useDebounced } from "../../lib/search";
import { membersQuery } from "../../lib/workspaces";
import { usePriorityLabel } from "../ui/priority";
import { type ChipOptions, FilterBar } from "./FilterBar";

export interface ProjectFilterState {
  /** The settled query the views filter by. */
  q: string;
  text: string;
  setText: (text: string) => void;
}

export function useProjectFilter(): ProjectFilterState {
  const search = useSearch({ strict: false }) as { q?: string };
  const navigate = useNavigate();
  const q = search.q ?? "";
  const [text, setText] = useState(q);
  const settled = useDebounced(text.trim());
  // The address changes elsewhere (Back, a link): the box follows.
  useEffect(() => setText((current) => (current.trim() === q ? current : q)), [q]);
  useEffect(() => {
    if (settled === q) return;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, q: settled || undefined }),
      replace: true,
    });
  }, [settled, q, navigate]);
  return { q, text, setText };
}

export function ProjectFilter({
  workspaceId,
  columns,
  filter,
}: {
  workspaceId: string;
  columns: readonly Column[];
  filter: ProjectFilterState;
}) {
  const { t } = useTranslation();
  const priorityLabel = usePriorityLabel();
  const members = useQuery(membersQuery(workspaceId));
  const labels = useQuery(labelsQuery(workspaceId));
  const options: ChipOptions = {
    assignee: [
      { value: "me", label: t("search.filter.me") },
      ...(members.data ?? []).map((m) => ({ value: m.email, label: m.name })),
    ],
    status: columns.map((c) => ({ value: c.name, label: c.name })),
    priority: PRIORITIES.map((p) => ({ value: p, label: priorityLabel(p) })),
    label: (labels.data ?? []).map((l) => ({ value: l.name, label: l.name })),
    due: [
      { value: "today", label: t("search.filter.dueToday") },
      { value: "this-week", label: t("search.filter.dueThisWeek") },
      { value: "overdue", label: t("search.filter.dueOverdue") },
      { value: "none", label: t("search.filter.dueNone") },
    ],
  };
  return <FilterBar value={filter.text} onChange={filter.setText} options={options} />;
}
