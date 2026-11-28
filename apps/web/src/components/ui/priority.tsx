/**
 * Task priority (feature 003 data-model.md `task.priority`): an icon plus its name, never colour
 * alone (002 FR-027), and a picker over the five fixed values.
 */
import { PRIORITIES, type Priority } from "@ppm/shared";
import { useTranslation } from "react-i18next";
import { PriorityIcon } from "../icons";
import { Select } from "./select";

/** How many bars each priority's icon fills. */
export const PRIORITY_LEVEL: Record<Priority, 0 | 1 | 2 | 3 | 4> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
};

export function usePriorityLabel(): (priority: Priority) => string {
  const { t } = useTranslation();
  const labels: Record<Priority, () => string> = {
    none: () => t("tasks.priorities.none"),
    low: () => t("tasks.priorities.low"),
    medium: () => t("tasks.priorities.medium"),
    high: () => t("tasks.priorities.high"),
    urgent: () => t("tasks.priorities.urgent"),
  };
  return (priority) => labels[priority]();
}

/** The priority as an icon with its name; `compact` hides the name visually (cards). */
export function PriorityBadge({
  priority,
  compact = false,
}: {
  priority: Priority;
  compact?: boolean;
}) {
  const label = usePriorityLabel();
  if (priority === "none" && compact) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted" title={label(priority)}>
      <PriorityIcon level={PRIORITY_LEVEL[priority]} className="shrink-0 text-ink" />
      <span className={compact ? "sr-only" : ""}>{label(priority)}</span>
    </span>
  );
}

export function PrioritySelect({
  value,
  onChange,
  disabled,
}: {
  value: Priority;
  onChange: (priority: Priority) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const label = usePriorityLabel();
  return (
    <Select
      label={t("tasks.priorityLabel")}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as Priority)}
    >
      {PRIORITIES.map((p) => (
        <option key={p} value={p}>
          {label(p)}
        </option>
      ))}
    </Select>
  );
}
