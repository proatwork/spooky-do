/**
 * The filter box with its chips (feature 010 FR-002, FR-009, ui: spec Communication "Filter box",
 * "Chips"). The text is the source of truth: a chip rewrites its own filter in the text
 * (`withChipValues`) and shows what the text says (`chipValues`), so typing and choosing stay in
 * step. Escape or the clear button empties it.
 */
import {
  CHIP_FILTERS,
  chipValues,
  MAX_QUERY_LENGTH,
  parseQuery,
  withChipValues,
} from "@ppm/shared";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ChevronIcon, CloseIcon } from "../icons";
import { Menu, MenuRadioGroup } from "../ui/menu";

export type ChipKey = (typeof CHIP_FILTERS)[number];

export interface ChipOption {
  value: string;
  label: string;
}

export type ChipOptions = Partial<Record<ChipKey, ChipOption[]>>;

const ANY = "";

export function FilterBar({
  value,
  onChange,
  options,
  placeholder,
  label,
}: {
  value: string;
  onChange: (text: string) => void;
  /** The chips to show, each with its choices; chips without options aren't shown. */
  options: ChipOptions;
  placeholder?: string;
  /** The box's accessible name. */
  label?: string;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const parsed = parseQuery(value);
  const chipName: Record<ChipKey, string> = {
    assignee: t("search.filter.assignee"),
    status: t("search.filter.status"),
    priority: t("search.filter.priority"),
    label: t("search.filter.label"),
    due: t("search.filter.due"),
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="relative flex items-center">
        <input
          id={inputId}
          type="search"
          value={value}
          maxLength={MAX_QUERY_LENGTH}
          aria-label={label ?? t("search.filter.placeholder")}
          placeholder={placeholder ?? t("search.filter.placeholder")}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && value) {
              e.stopPropagation();
              onChange("");
            }
          }}
          className="min-h-9 w-full rounded-md border border-line-strong bg-surface-raised px-3 pr-9 text-sm text-ink placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={t("search.filter.clear")}
            title={t("search.filter.clear")}
            className="absolute right-1.5 inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
          >
            <CloseIcon />
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {CHIP_FILTERS.map((key) => {
          const choices = options[key];
          if (!choices || choices.length === 0) return null;
          const chosen = chipValues(parsed, key)[0] ?? ANY;
          const shown = choices.find((c) => c.value.toLowerCase() === chosen.toLowerCase());
          const valueLabel = chosen === ANY ? t("search.filter.any") : (shown?.label ?? chosen);
          return (
            <Menu
              key={key}
              label=""
              ariaLabel={t("search.filter.chipLabel", { filter: chipName[key], value: valueLabel })}
              triggerClassName={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-sm ${
                chosen === ANY ? "border-line text-muted" : "border-line-strong text-ink"
              }`}
              trigger={
                <>
                  <span>
                    {chipName[key]}: {valueLabel}
                  </span>
                  <ChevronIcon className="shrink-0" />
                </>
              }
            >
              <MenuRadioGroup
                label={chipName[key]}
                value={shown?.value ?? chosen}
                closeOnClick
                onValueChange={(next: string) =>
                  onChange(withChipValues(value, key, next === ANY ? [] : [next]))
                }
                options={[{ value: ANY, label: t("search.filter.any") }, ...choices]}
              />
            </Menu>
          );
        })}
      </div>
    </div>
  );
}
