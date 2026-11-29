/**
 * A short single choice shown as one row of segments (Base UI RadioGroup), e.g. Light, Dark,
 * Auto. Arrow keys move between the segments; the selected one is tinted, bordered and bold.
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
}: {
  label: ReactNode;
  value: V;
  onValueChange: (value: V) => void;
  options: readonly RadioOption<V>[];
  disabled?: boolean;
  /** The id of text that explains the choice, e.g. why it's unavailable. */
  describedBy?: string | undefined;
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={labelId} className={LABEL_CLASS}>
        {label}
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        value={value}
        onValueChange={(v) => onValueChange(v as V)}
        disabled={disabled}
        className="flex flex-wrap gap-1 self-start data-[disabled]:opacity-55 rounded-lg border border-line-strong bg-surface-raised p-1"
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md border border-transparent px-3 text-sm text-ink transition-colors duration-150 select-none hover:bg-hover data-[checked]:border-accent data-[checked]:bg-accent-soft data-[checked]:font-semibold"
          >
            {option.visual ? (
              <span aria-hidden="true" className="text-muted">
                {option.visual}
              </span>
            ) : null}
            <span>{option.label}</span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
