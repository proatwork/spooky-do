/** A dropdown menu (Base UI Menu) with the app's styling, including radio groups (feature 002). */
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { type ComponentProps, type ReactNode, useId } from "react";
import { CheckIcon } from "../icons";

/**
 * The highlighted item carries the focus ring (FR-025): Base UI moves focus or a virtual
 * highlight between items, and a tint alone is far below 3:1.
 */
const ITEM_CLASS =
  "flex min-h-8 cursor-default items-center gap-2 rounded-sm px-2.5 text-sm text-ink outline-none select-none data-[highlighted]:bg-hover data-[highlighted]:outline-solid data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-focus data-[disabled]:opacity-55";

export function Menu({
  trigger,
  label,
  align = "start",
  side = "bottom",
  triggerClassName = "",
  ariaLabel,
  children,
}: {
  trigger: ReactNode;
  /** What the trigger does; its accessible name is the visible content followed by this. */
  label: string;
  /** The trigger's whole accessible name instead, when it must start with a label ("Status: Done"). */
  ariaLabel?: string;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom";
  triggerClassName?: string;
  children: ReactNode;
}) {
  const contentId = useId();
  const labelId = useId();
  return (
    <BaseMenu.Root>
      {/* The name starts with what the trigger shows, then says what it does (WCAG 2.5.3). */}
      <span id={labelId} hidden>
        {label}
      </span>
      <BaseMenu.Trigger
        aria-labelledby={ariaLabel ? undefined : `${contentId} ${labelId}`}
        aria-label={ariaLabel}
        className={`inline-flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-hover data-[popup-open]:bg-hover ${triggerClassName}`}
      >
        <span id={contentId} className="contents">
          {trigger}
        </span>
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner align={align} side={side} sideOffset={4} className="z-50">
          <BaseMenu.Popup className="min-w-52 rounded-lg border border-line bg-surface-raised p-1 text-ink shadow-lg transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0">
            {children}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export function MenuItem({ className = "", ...props }: ComponentProps<typeof BaseMenu.Item>) {
  return <BaseMenu.Item className={`${ITEM_CLASS} ${className}`} {...props} />;
}

export function MenuGroup({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted">
        {label}
      </BaseMenu.GroupLabel>
      {children}
    </BaseMenu.Group>
  );
}

export function MenuSeparator() {
  return <BaseMenu.Separator className="-mx-1 my-1 border-t border-line" />;
}

/** A labelled group of mutually exclusive choices; the current one shows a check mark. */
export function MenuRadioGroup<V extends string>({
  label,
  value,
  onValueChange,
  options,
  closeOnClick = false,
}: {
  label: ReactNode;
  value: V;
  onValueChange: (value: V) => void;
  options: readonly { value: V; label: ReactNode; icon?: ReactNode }[];
  /** Close the menu on a choice, for menus that hold only this group. */
  closeOnClick?: boolean;
}) {
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted">
        {label}
      </BaseMenu.GroupLabel>
      <BaseMenu.RadioGroup value={value} onValueChange={(v) => onValueChange(v as V)}>
        {options.map((option) => (
          <BaseMenu.RadioItem
            key={option.value}
            value={option.value}
            closeOnClick={closeOnClick}
            className={`${ITEM_CLASS} data-[checked]:font-medium`}
          >
            <span className="text-muted">{option.icon}</span>
            <span className="flex-1">{option.label}</span>
            <BaseMenu.RadioItemIndicator className="text-accent">
              <CheckIcon />
            </BaseMenu.RadioItemIndicator>
          </BaseMenu.RadioItem>
        ))}
      </BaseMenu.RadioGroup>
    </BaseMenu.Group>
  );
}
