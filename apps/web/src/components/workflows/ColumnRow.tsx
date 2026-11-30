/**
 * One column of a template in the editor (feature 009 contracts/ui-contract.md "Template
 * editor"): a drag handle, the icon menu, the name (saved on blur and on Enter), the category,
 * the colour menu and a "More" menu with Move up, Move down and Remove column. People who can't
 * change the template see the same facts as text, without disabled controls.
 */

import { useSortable } from "@dnd-kit/sortable";
import {
  COLOR_PRESETS,
  COLUMN_ICONS,
  type ColorPreset,
  type ColumnIcon as ColumnIconName,
  columnNameSchema,
  MAX_COLUMN_NAME_LENGTH,
  STATUS_CATEGORIES,
  type StatusCategory,
} from "@ppm/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TemplateColumn } from "../../lib/workflows";
import { ColumnIcon, GripIcon, MoreIcon } from "../icons";
import { CONTROL_CLASS } from "../ui/field";
import { Menu, MenuItem, MenuRadioGroup, MenuSeparator } from "../ui/menu";
import { Select } from "../ui/select";
import { presetAccent, Swatch, usePresetName } from "../ui/swatch";

/** The translated names of categories and icons, for selects, menus and screen readers. */
export function useWorkflowNames() {
  const { t } = useTranslation();
  return {
    category: (category: StatusCategory) => t(`workflows.categories.${category}`),
    icon: (icon: ColumnIconName) => t(`workflows.icons.${icon}`),
  };
}

/** The column's icon in its preset colour; colour is never the only signal (PRODUCT.md). */
export function TintedIcon({ column }: { column: Pick<TemplateColumn, "icon" | "color"> }) {
  return (
    <span
      data-accent={presetAccent(column.color)}
      className={`inline-flex shrink-0 ${column.color === "neutral" ? "text-muted" : "text-accent"}`}
    >
      <ColumnIcon name={column.icon} />
    </span>
  );
}

const ROW_CLASS =
  "flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-raised px-2 py-2";

/** A row for someone who can only read the template. */
export function ColumnRowText({ column }: { column: TemplateColumn }) {
  const { t } = useTranslation();
  const names = useWorkflowNames();
  const presetName = usePresetName();
  return (
    <li className={ROW_CLASS}>
      <TintedIcon column={column} />
      <span className="min-w-0 flex-1 text-sm font-medium break-words text-ink">{column.name}</span>
      <span className="text-sm text-muted">
        {t("workflows.readOnlyColumn", {
          category: names.category(column.category),
          color: presetName(column.color),
        })}
      </span>
    </li>
  );
}

/**
 * A removed column whose tasks are still moving (spec FR-014, ui-contract "Template editor"): its
 * name and where its tasks go, with no controls until the move finishes.
 */
export function MovingColumnRow({ column, target }: { column: TemplateColumn; target: string }) {
  const { t } = useTranslation();
  return (
    <li className={`${ROW_CLASS} opacity-70`}>
      <TintedIcon column={column} />
      <span className="min-w-0 flex-1 text-sm font-medium break-words text-ink">{column.name}</span>
      <span className="text-sm text-muted">{t("workflows.movingTo", { target })}</span>
    </li>
  );
}

export interface ColumnRowActions {
  onRename: (name: string) => void;
  onCategory: (category: StatusCategory) => void;
  onColor: (color: ColorPreset) => void;
  onIcon: (icon: ColumnIconName) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}

export function ColumnRow({
  column,
  index,
  total,
  ...actions
}: ColumnRowActions & {
  column: TemplateColumn;
  /** Zero-based place in the list, for the name field's label and the move actions. */
  index: number;
  total: number;
}) {
  const { t } = useTranslation();
  const names = useWorkflowNames();
  const presetName = usePresetName();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({ id: column.id });

  return (
    <li
      ref={setNodeRef}
      data-column-id={column.id}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
      }}
      className={ROW_CLASS}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("workflows.reorder", { column: column.name })}
        className="inline-flex min-h-7 min-w-7 shrink-0 cursor-grab items-center justify-center rounded-sm text-muted hover:bg-hover"
      >
        <GripIcon />
      </button>
      <Menu
        trigger={<TintedIcon column={column} />}
        label=""
        ariaLabel={t("workflows.iconOf", { column: column.name, icon: names.icon(column.icon) })}
        triggerClassName="px-1.5"
      >
        <MenuRadioGroup
          label={t("workflows.iconLabel")}
          value={column.icon}
          onValueChange={actions.onIcon}
          closeOnClick
          options={COLUMN_ICONS.map((icon) => ({
            value: icon,
            label: names.icon(icon),
            icon: <ColumnIcon name={icon} />,
          }))}
        />
      </Menu>
      <NameField
        name={column.name}
        label={t("workflows.columnName", { position: index + 1 })}
        onSave={actions.onRename}
      />
      <div className="w-36">
        <Select
          label={t("workflows.categoryOf", { column: column.name })}
          hideLabel
          value={column.category}
          onChange={(e) => actions.onCategory(e.target.value as StatusCategory)}
        >
          {STATUS_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {names.category(c)}
            </option>
          ))}
        </Select>
      </div>
      <Menu
        trigger={<Swatch color={column.color} />}
        label=""
        ariaLabel={t("workflows.colorOf", { column: column.name, color: presetName(column.color) })}
        triggerClassName="px-2"
      >
        <MenuRadioGroup
          label={t("workflows.colorLabel")}
          value={column.color}
          onValueChange={actions.onColor}
          closeOnClick
          options={COLOR_PRESETS.map((color) => ({
            value: color,
            label: presetName(color),
            icon: <Swatch color={color} />,
          }))}
        />
      </Menu>
      <Menu
        trigger={<MoreIcon />}
        label=""
        ariaLabel={t("workflows.columnActions", { column: column.name })}
        align="end"
        triggerClassName="px-1.5"
      >
        <MenuItem disabled={index === 0} onClick={actions.onMoveUp}>
          {t("workflows.moveUp")}
        </MenuItem>
        <MenuItem disabled={index === total - 1} onClick={actions.onMoveDown}>
          {t("workflows.moveDown")}
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={total <= 1} onClick={actions.onRemove}>
          {t("workflows.removeColumn")}
        </MenuItem>
      </Menu>
    </li>
  );
}

/** The column's name, edited in place: Enter or leaving saves, Escape puts it back. */
function NameField({
  name,
  label,
  onSave,
}: {
  name: string;
  label: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  /** What Enter already sent, so leaving the field afterwards doesn't send it again. */
  const sent = useRef<string | null>(null);
  // A save, a conflict reload or someone else's rename brings a new name in.
  useEffect(() => {
    setDraft(name);
    sent.current = null;
  }, [name]);

  function save() {
    const parsed = columnNameSchema.safeParse(draft);
    if (!parsed.success || parsed.data === name) {
      setDraft(name);
      return;
    }
    if (parsed.data === sent.current) return;
    sent.current = parsed.data;
    setDraft(parsed.data);
    onSave(parsed.data);
  }

  return (
    <input
      aria-label={label}
      value={draft}
      maxLength={MAX_COLUMN_NAME_LENGTH}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        } else if (e.key === "Escape") {
          setDraft(name);
        }
      }}
      className={`${CONTROL_CLASS} min-w-40 flex-1`}
    />
  );
}
