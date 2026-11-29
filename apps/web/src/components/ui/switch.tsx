/**
 * An on/off switch (feature 006: the inbox's "Unread only" and notification settings): a native
 * checkbox with `role="switch"` inside its label, so the name, keyboard and form behaviour come
 * from the platform, drawn as a track and thumb beside it (pseudo-elements on inputs don't render
 * in every browser). Base UI's Switch was tried first; its labelling tripped axe's
 * label-content-name-mismatch rule.
 */
export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled = false,
  hideLabel = false,
  describedBy,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Keeps the label for screen readers only, e.g. in a table cell under a column heading. */
  hideLabel?: boolean;
  /** The id of text that explains the switch, e.g. why it's unavailable. */
  describedBy?: string | undefined;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink has-disabled:cursor-not-allowed has-disabled:opacity-50">
      <span className="relative inline-flex shrink-0">
        <input
          type="checkbox"
          role="switch"
          // Native checkboxes expose their state already; stated for tools that read only ARIA.
          aria-checked={checked}
          aria-describedby={describedBy}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onCheckedChange(e.currentTarget.checked)}
          // Transparent over the track, so the control itself is what's clicked and focused.
          className="peer absolute inset-0 z-10 m-0 cursor-[inherit] opacity-0"
        />
        <span
          aria-hidden="true"
          className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-line-strong bg-surface-sunken transition-colors duration-150 peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus motion-reduce:transition-none peer-checked:[&>span]:translate-x-4 peer-checked:[&>span]:bg-accent-ink"
        >
          <span className="ml-0.5 size-3.5 rounded-full bg-ink transition-transform duration-150 motion-reduce:transition-none" />
        </span>
      </span>
      {hideLabel ? <span className="sr-only">{label}</span> : label}
    </label>
  );
}
