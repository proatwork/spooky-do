/**
 * Choose any number of people (feature 003 FR-008, contracts/ui-contract.md `PeoplePicker`): a
 * button showing who's chosen, opening a filterable list with a check on each chosen person.
 * People who left the workspace stay listed while chosen, marked as such (spec Edge Cases).
 */
import { Combobox } from "@base-ui/react/combobox";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, ChevronIcon } from "../icons";
import { UserAvatar } from "../UserAvatar";
import { LABEL_CLASS } from "./field";

export interface Person {
  userId: string;
  name: string;
  image: string | null;
  inWorkspace: boolean;
}

const ITEM_CLASS =
  "flex min-h-8 cursor-default items-center gap-2 rounded-sm px-2.5 text-sm text-ink outline-none select-none data-[highlighted]:bg-hover data-[highlighted]:outline-solid data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-focus";
const AVATAR_PX = 20;

export function PeoplePicker({
  label,
  people,
  value,
  onChange,
  disabled = false,
  triggerLabel,
  triggerClassName,
  trigger,
}: {
  /** Replaces what the trigger shows (names and chevron), e.g. with avatars only; needs `triggerLabel`. */
  trigger?: ReactNode;
  label: string;
  /**
   * The trigger's whole accessible name ("Assignees: Ana Pop"), for a chip whose label isn't
   * shown (feature 005 contracts/ui-contract.md). The visible label is then left out.
   */
  triggerLabel?: string;
  /** Replaces the trigger's field styling, e.g. for a chip. */
  triggerClassName?: string;
  /** Everyone who can be chosen. */
  people: Person[];
  value: Person[];
  onChange: (people: Person[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const chosen = new Set(value.map((p) => p.userId));
  const options = [...value.filter((p) => !p.inWorkspace), ...people];

  return (
    <div className="flex flex-col gap-1.5">
      {triggerLabel ? null : (
        <span id={labelId} className={LABEL_CLASS}>
          {label}
        </span>
      )}
      <Combobox.Root<Person, true>
        multiple
        items={options}
        value={value}
        onValueChange={(next) => onChange(next)}
        itemToStringLabel={(p) => p.name}
        isItemEqualToValue={(a, b) => a.userId === b.userId}
        disabled={disabled}
      >
        <Combobox.Trigger
          role="button"
          // Named by the label and what it shows, so the visible text is in the name (WCAG 2.5.3).
          aria-labelledby={
            triggerLabel ? undefined : trigger ? labelId : `${labelId} ${labelId}-value`
          }
          aria-label={triggerLabel}
          className={
            triggerClassName ??
            "flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md border border-line-strong bg-surface-raised px-2.5 text-left text-sm text-ink hover:not-disabled:border-ink disabled:opacity-55"
          }
        >
          {trigger ?? (
            <>
              <span
                id={`${labelId}-value`}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
              >
                {value.length === 0 ? (
                  <span className="text-muted">{t("tasks.unassigned")}</span>
                ) : (
                  value.map((p) => (
                    <span
                      key={p.userId}
                      className="inline-flex max-w-full min-w-0 items-center gap-1"
                    >
                      <UserAvatar name={p.name} image={p.image} size={AVATAR_PX} />
                      <span className="truncate">{p.name}</span>
                    </span>
                  ))
                )}
              </span>
              <ChevronIcon className="shrink-0 text-muted" />
            </>
          )}
        </Combobox.Trigger>
        <Combobox.Portal>
          <Combobox.Positioner align="start" sideOffset={4} className="z-50">
            <Combobox.Popup className="flex max-h-[min(22rem,var(--available-height))] w-[max(var(--anchor-width),16rem)] flex-col rounded-lg border border-line bg-surface-raised text-ink shadow-lg">
              <div className="border-b border-line p-1.5">
                <Combobox.Input
                  aria-label={t("tasks.findPeople")}
                  placeholder={t("tasks.findPeople")}
                  className="min-h-8 w-full rounded-sm border border-line-strong bg-surface px-2.5 text-sm text-ink placeholder:text-muted"
                />
              </div>
              <Combobox.Empty className="px-3 py-2 text-sm text-muted empty:hidden">
                {t("tasks.noPeopleMatch")}
              </Combobox.Empty>
              <Combobox.List className="min-h-0 flex-1 overflow-y-auto p-1 empty:hidden">
                {(p: Person) => (
                  <Combobox.Item key={p.userId} value={p} className={ITEM_CLASS}>
                    <UserAvatar name={p.name} image={p.image} size={AVATAR_PX} />
                    <span className="min-w-0 flex-1 truncate">
                      {p.name}
                      {p.inWorkspace ? null : (
                        <span className="block text-xs text-muted">
                          {t("tasks.noLongerInWorkspace")}
                        </span>
                      )}
                    </span>
                    {chosen.has(p.userId) ? <CheckIcon className="shrink-0 text-accent" /> : null}
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </div>
  );
}
