/**
 * A task's labels as chips (feature 009 contracts/ui-contract.md "Labels on tasks"): the name on a
 * soft tint of its preset, never colour alone. Cards and rows show the first few and "+n", whose
 * title and accessible name list the rest.
 */
import { useTranslation } from "react-i18next";
import type { Label } from "../../lib/labels";
import { presetAccent } from "../ui/swatch";

/** Chips a card or row shows before "+n" (ui-contract). */
export const COMPACT_LABELS = 3;

export function LabelChip({ label, onRemove }: { label: Label; onRemove?: () => void }) {
  const { t } = useTranslation();
  return (
    <span
      data-accent={presetAccent(label.color)}
      className={`inline-flex min-h-5 max-w-full min-w-0 items-center gap-1 rounded-md border px-1.5 text-xs ${
        label.color === "neutral"
          ? "border-line bg-surface-sunken text-ink"
          : "border-transparent bg-accent-soft text-ink"
      }`}
    >
      <span className="truncate">{label.name}</span>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("labels.remove", { label: label.name })}
          title={t("labels.remove", { label: label.name })}
          className="-mr-1 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-hover hover:text-ink"
        >
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </span>
  );
}

export function LabelChips({
  labels,
  compact = false,
}: {
  labels: readonly Label[];
  /** Cards and rows: the first few, then "+n". */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  if (labels.length === 0) return null;
  const shown = compact ? labels.slice(0, COMPACT_LABELS) : labels;
  const rest = labels.slice(shown.length);
  const restNames = rest.map((l) => l.name).join(", ");
  return (
    <ul aria-label={t("labels.listLabel")} className="flex min-w-0 flex-wrap items-center gap-1">
      {shown.map((label) => (
        <li key={label.id} className="min-w-0">
          <LabelChip label={label} />
        </li>
      ))}
      {rest.length > 0 ? (
        <li>
          <span
            role="img"
            title={restNames}
            aria-label={t("labels.more", { count: rest.length, names: restNames })}
            className="inline-flex min-h-5 items-center rounded-md border border-line px-1.5 text-xs text-muted"
          >
            <span aria-hidden="true">+{rest.length}</span>
          </span>
        </li>
      ) : null}
    </ul>
  );
}
