/**
 * A single choice shown as cards (Base UI RadioGroup; feature 002 FR-022): one group, operated
 * with the arrow keys. Each card shows its name as text, and the selected one is marked by a
 * border, a tint and a check mark, not by colour alone.
 */
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { type ReactNode, useId } from "react";
import { CheckIcon } from "../icons";
import { LABEL_CLASS } from "./field";

export interface RadioOption<V extends string> {
  value: V;
  label: ReactNode;
  /** Shown before the label, e.g. a colour swatch or an icon. Decorative. */
  visual?: ReactNode;
}

export function RadioCards<V extends string>({
  label,
  value,
  onValueChange,
  options,
}: {
  label: ReactNode;
  value: V;
  onValueChange: (value: V) => void;
  options: readonly RadioOption<V>[];
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={labelId} className={LABEL_CLASS}>
        {label}
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        value={value}
        onValueChange={(v) => onValueChange(v as V)}
        className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2"
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            className="group flex min-h-10 min-w-0 cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface-raised px-3 text-sm text-ink transition-colors duration-150 select-none hover:bg-hover data-[checked]:border-accent data-[checked]:bg-accent-soft data-[checked]:font-medium"
          >
            {option.visual ? <span aria-hidden="true">{option.visual}</span> : null}
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            <Radio.Indicator className="text-accent" aria-hidden="true">
              <CheckIcon />
            </Radio.Indicator>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
