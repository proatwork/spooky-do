/**
 * A board column's header, as Kaneo's (feature 005 FR-008, FR-014): the column's icon in its
 * preset colour (feature 009), its name, how many tasks it holds ("{count} tasks" for screen readers) and, for those
 * who may add, a "+" that opens the new-task dialog with this column's status. A column being
 * removed is muted and says where its tasks are going (feature 009 FR-014).
 */
import { useTranslation } from "react-i18next";
import type { Column } from "../../lib/projects";
import { ColumnIcon, PlusIcon } from "../icons";
import { presetAccent } from "../ui/swatch";

/** The id of a moving column's "Moving tasks to…" note, which describes its card list. */
export const movingNoteId = (nameId: string) => `${nameId}-moving`;

export function ColumnHeader({
  column,
  nameId,
  count,
  onAdd,
  movingTo,
  filtered = false,
}: {
  /** Feature 010: the count is of tasks matching the board's filter. */
  filtered?: boolean;
  column: Column;
  /** The name's id: the column's card list is named by it. */
  nameId: string;
  /** Unknown until the column's first page arrives. */
  count: number | undefined;
  /** Shown only when the person may add tasks here. */
  onAdd?: (() => void) | undefined;
  /** Set while the column is being removed: the name of the column its tasks move to. */
  movingTo?: string | undefined;
}) {
  const { t } = useTranslation();
  const moving = movingTo !== undefined;
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-2 px-1">
      <h2
        className={`flex min-w-0 items-center gap-2 text-sm font-semibold ${moving ? "text-muted" : "text-ink"}`}
      >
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
            {filtered ? (
              t("search.filter.matching", { count })
            ) : (
              <>
                <span aria-hidden="true">{count}</span>
                <span className="sr-only">{t("board.taskCount", { count })}</span>
              </>
            )}
          </span>
        ) : null}
      </h2>
      {movingTo ? (
        <p id={movingNoteId(nameId)} className="w-full text-xs text-muted">
          {t("workflows.movingTo", { target: movingTo })}
        </p>
      ) : null}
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
