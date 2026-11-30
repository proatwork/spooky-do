/**
 * A board column's header, as Kaneo's (feature 005 FR-008, FR-014): the column's icon in its
 * preset colour (feature 009), its name, how many tasks it holds ("{count} tasks" for screen readers) and, for those
 * who may add, a "+" that opens the new-task dialog with this column's status.
 */
import { useTranslation } from "react-i18next";
import type { Column } from "../../lib/projects";
import { ColumnIcon, PlusIcon } from "../icons";
import { presetAccent } from "../ui/swatch";

export function ColumnHeader({
  column,
  nameId,
  count,
  onAdd,
}: {
  column: Column;
  /** The name's id: the column's card list is named by it. */
  nameId: string;
  /** Unknown until the column's first page arrives. */
  count: number | undefined;
  /** Shown only when the person may add tasks here. */
  onAdd?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-8 items-center gap-2 px-1">
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
        <span
          data-accent={presetAccent(column.color)}
          className={column.color === "neutral" ? "text-muted" : "text-accent"}
        >
          <ColumnIcon name={column.icon} className="shrink-0" />
        </span>
        <span id={nameId} className="truncate">
          {column.name}
        </span>
        {count !== undefined ? (
          <span className="text-xs font-normal text-muted tabular-nums">
            <span aria-hidden="true">{count}</span>
            <span className="sr-only">{t("board.taskCount", { count })}</span>
          </span>
        ) : null}
      </h2>
      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          aria-label={t("board.addTaskTo", { column: column.name })}
          title={t("board.addTaskTo", { column: column.name })}
          className="ml-auto inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
        >
          <PlusIcon />
        </button>
      ) : null}
    </div>
  );
}
