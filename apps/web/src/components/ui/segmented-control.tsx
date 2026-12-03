/**
 * A short single choice shown as one row of segments (Base UI RadioGroup), e.g. Light, Dark,
 * Auto. Arrow keys move between the segments; the selected one is tinted, bordered and bold.
 * `compact` (feature 016, research R7) shows only each option's icon; the group label and the
 * option labels stay as the accessible names, and each label is the segment's tooltip.
 */
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { type ReactNode, useId } from "react";
import { LABEL_CLASS } from "./field";
import type { RadioOption } from "./radio-cards";

export function SegmentedControl<V extends string>({
  label,
  value,
  onValueChange,
  options,
  disabled = false,
  describedBy,
  compact = false,
}: {
  label: ReactNode;
  value: V;
  onValueChange: (value: V) => void;
  options: readonly RadioOption<V>[];
  disabled?: boolean;
  /** The id of text that explains the choice, e.g. why it's unavailable. */
  describedBy?: string | undefined;
  /** Icons only, for tight spots such as the sidebar's bottom row. */
  compact?: boolean;
}) {
  const labelId = useId();
  return (
    <div className={compact ? "flex" : "flex flex-col gap-2"}>
      <span id={labelId} className={compact ? "sr-only" : LABEL_CLASS}>
        {label}
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        value={value}
        onValueChange={(v) => onValueChange(v as V)}
        disabled={disabled}
        className={`flex flex-wrap self-start data-[disabled]:opacity-55 rounded-lg border border-line-strong bg-surface-raised ${compact ? "gap-0.5 p-0.5" : "gap-1 p-1"}`}
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            title={compact && typeof option.label === "string" ? option.label : undefined}
            className={`flex cursor-pointer items-center rounded-md border border-transparent text-sm text-ink transition-colors duration-150 select-none hover:bg-hover data-[checked]:border-accent data-[checked]:bg-accent-soft data-[checked]:font-semibold ${compact ? "min-h-7 min-w-7 justify-center px-1.5" : "min-h-8 gap-2 px-3"}`}
          >
            {option.visual ? (
              <span aria-hidden="true" className="text-muted">
                {option.visual}
              </span>
            ) : null}
            <span className={compact ? "sr-only" : undefined}>{option.label}</span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
