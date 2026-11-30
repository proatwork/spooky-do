/**
 * Add, remove and create a task's labels (feature 009 FR-002, contracts/ui-contract.md "Labels on
 * tasks"): a button opening a filterable list with a check on each label the task has. Typing a
 * name no label has offers "Create label {name}" as the last option (SC-001: 3 interactions).
 */
import { Combobox } from "@base-ui/react/combobox";
import { labelNameSchema } from "@ppm/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Label, labelNamed } from "../../lib/labels";
import { CheckIcon, PlusIcon } from "../icons";
import { presetAccent } from "../ui/swatch";

/** The extra option that creates a label from what was typed. */
interface CreateOption {
  id: "";
  name: string;
  create: true;
}
type Option = Label | CreateOption;

const isCreate = (o: Option): o is CreateOption => "create" in o;

const ITEM_CLASS =
  "flex min-h-8 cursor-default items-center gap-2 rounded-sm px-2.5 text-sm text-ink outline-none select-none data-[highlighted]:bg-hover data-[highlighted]:outline-solid data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-focus";

export function LabelPicker({
  labels,
  value,
  onToggle,
  onCreate,
  triggerClassName,
}: {
  /** Every label in the workspace. */
  labels: readonly Label[];
  /** The task's label IDs. */
  value: readonly string[];
  onToggle: (labelId: string, on: boolean) => void;
  onCreate: (name: string) => void;
  triggerClassName?: string;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const chosen = new Set(value);
  const typed = labelNameSchema.safeParse(query);
  const offerCreate = typed.success && labelNamed(typed.data, labels) === undefined;
  const items: Option[] = [
    ...labels,
    ...(offerCreate ? [{ id: "", name: typed.data, create: true } as const] : []),
  ];
  const selected = labels.filter((l) => chosen.has(l.id));

  return (
    <Combobox.Root<Option, true>
      multiple
      items={items}
      value={selected}
      inputValue={query}
      onInputValueChange={setQuery}
      onValueChange={(next) => {
        const created = next.find(isCreate);
        if (created) {
          onCreate(created.name);
          setQuery("");
          return;
        }
        const ids = new Set(next.map((o) => o.id));
        for (const label of labels) {
          if (ids.has(label.id) !== chosen.has(label.id)) onToggle(label.id, ids.has(label.id));
        }
      }}
      itemToStringLabel={(o) => o.name}
      isItemEqualToValue={(a, b) => a.id === b.id && isCreate(a) === isCreate(b)}
      // The create option always shows while it's offered; labels filter by name.
      filter={(o, q) => isCreate(o) || o.name.toLowerCase().includes(q.trim().toLowerCase())}
    >
      <Combobox.Trigger
        role="button"
        aria-label={t("labels.add")}
        className={
          triggerClassName ??
          "inline-flex min-h-7 items-center gap-1 rounded-md border border-dashed border-line-strong px-2 text-xs text-muted hover:border-ink hover:text-ink"
        }
      >
        <PlusIcon size={14} />
        <span>{t("labels.add")}</span>
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner align="start" sideOffset={4} className="z-50">
          <Combobox.Popup className="flex max-h-[min(22rem,var(--available-height))] w-64 flex-col rounded-lg border border-line bg-surface-raised text-ink shadow-lg">
            <div className="border-b border-line p-1.5">
              <Combobox.Input
                aria-label={t("labels.find")}
                placeholder={t("labels.find")}
                className="min-h-8 w-full rounded-sm border border-line-strong bg-surface px-2.5 text-sm text-ink placeholder:text-muted"
              />
            </div>
            <Combobox.Empty className="px-3 py-2 text-sm text-muted empty:hidden">
              {t("labels.noneMatch")}
            </Combobox.Empty>
            <Combobox.List className="min-h-0 flex-1 overflow-y-auto p-1 empty:hidden">
              {(o: Option) =>
                isCreate(o) ? (
                  <Combobox.Item key="__create" value={o} className={ITEM_CLASS}>
                    <PlusIcon className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">
                      {t("labels.create", { name: o.name })}
                    </span>
                  </Combobox.Item>
                ) : (
                  <Combobox.Item key={o.id} value={o} className={ITEM_CLASS}>
                    <span
                      data-accent={presetAccent(o.color)}
                      aria-hidden="true"
                      className={`size-2.5 shrink-0 rounded-full ${
                        o.color === "neutral" ? "border border-line-strong" : "bg-accent"
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    {chosen.has(o.id) ? <CheckIcon className="shrink-0 text-accent" /> : null}
                  </Combobox.Item>
                )
              }
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
