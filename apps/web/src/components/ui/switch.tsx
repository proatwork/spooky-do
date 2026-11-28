/**
 * An on/off switch (feature 006: the inbox's "Unread only" and notification settings): a native
 * checkbox with `role="switch"` inside its label, so the name, keyboard and form behaviour come
 * from the platform. Base UI's Switch was tried first; its labelling tripped axe's
 * label-content-name-mismatch rule.
 */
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
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink has-disabled:cursor-not-allowed has-disabled:opacity-50">
      <input
        type="checkbox"
        role="switch"
        // Native checkboxes expose their state already; stated for tools that read only ARIA.
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onCheckedChange(e.currentTarget.checked)}
        className="relative h-5 w-9 shrink-0 cursor-[inherit] appearance-none rounded-full border border-line-strong bg-surface-sunken transition-colors duration-150 before:absolute before:top-0.5 before:left-0.5 before:size-3.5 before:rounded-full before:bg-ink before:transition-transform before:duration-150 checked:border-accent checked:bg-accent checked:before:translate-x-4 checked:before:bg-accent-ink motion-reduce:transition-none motion-reduce:before:transition-none"
      />
      {label}
    </label>
  );
}
