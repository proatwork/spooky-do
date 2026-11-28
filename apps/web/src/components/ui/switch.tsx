/**
 * An on/off switch (feature 006: the inbox's "Unread only" and notification settings), on Base
 * UI's accessible `Switch` with a visible label.
 */
import { Switch as BaseSwitch } from "@base-ui/react/switch";

export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  // Wrapped in its label, as Base UI documents, so the switch's accessible name is the text.
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: Base UI's Switch.Root renders the control inside.
    <label className="inline-flex items-center gap-2 text-sm text-ink">
      <BaseSwitch.Root
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next)}
        disabled={disabled}
        className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-line-strong bg-surface-sunken transition-colors duration-150 data-[checked]:border-accent data-[checked]:bg-accent motion-reduce:transition-none disabled:opacity-50"
      >
        <BaseSwitch.Thumb className="ml-0.5 size-3.5 rounded-full bg-ink transition-transform duration-150 data-[checked]:translate-x-4 data-[checked]:bg-accent-ink motion-reduce:transition-none" />
      </BaseSwitch.Root>
      {label}
    </label>
  );
}
