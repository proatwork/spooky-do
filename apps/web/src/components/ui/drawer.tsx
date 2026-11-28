/**
 * A side drawer (Base UI Drawer; feature 002 FR-006): focus stays inside it; Escape, a tap
 * outside it or "Close menu" closes it, and focus returns to the button that opened it.
 */
import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import type { ReactNode } from "react";
import { CloseIcon } from "../icons";
import { buttonClass } from "./button";

const FADE =
  "transition-opacity duration-200 motion-reduce:transition-none data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";
const SLIDE =
  "transition-transform duration-200 motion-reduce:transition-none data-[starting-style]:-translate-x-full data-[ending-style]:-translate-x-full";

export function Drawer({
  open,
  onOpenChange,
  title,
  triggerLabel,
  triggerContent,
  closeLabel,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The dialog's accessible name. */
  title: string;
  /** "Open menu". */
  triggerLabel: string;
  triggerContent: ReactNode;
  /** "Close menu". */
  closeLabel: string;
  children: ReactNode;
}) {
  return (
    <BaseDrawer.Root open={open} onOpenChange={onOpenChange} swipeDirection="left">
      <BaseDrawer.Trigger aria-label={triggerLabel} className={buttonClass("ghost", "md", "px-2")}>
        {triggerContent}
      </BaseDrawer.Trigger>
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop className={`fixed inset-0 z-50 bg-backdrop ${FADE}`} />
        <BaseDrawer.Viewport className="fixed inset-0 z-50 flex">
          <BaseDrawer.Popup
            className={`relative flex h-full w-72 max-w-[calc(100%-3rem)] flex-col border-r border-line bg-surface-raised text-ink shadow-xl ${SLIDE}`}
          >
            <BaseDrawer.Title className="sr-only">{title}</BaseDrawer.Title>
            <div className="flex justify-end px-2 pt-2">
              <BaseDrawer.Close
                aria-label={closeLabel}
                className={buttonClass("ghost", "md", "px-2")}
              >
                <CloseIcon />
              </BaseDrawer.Close>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  );
}

const SLIDE_RIGHT =
  "transition-transform duration-200 motion-reduce:transition-none data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full";

/**
 * A modal panel from the right with no trigger of its own (feature 005 research R3): it dims and
 * blocks what's behind it, keeps focus inside, closes on Escape or an outside click, and returns
 * focus to what had it before. About half the width on wide screens, the whole screen on phones.
 * Slide and fade stop under reduced motion (styles.css).
 */
export function SidePanel({
  open,
  onOpenChange,
  title,
  finalFocus,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The dialog's accessible name. */
  title: string;
  /** Where focus goes on close, if not back to what had it before. */
  finalFocus?: () => HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <BaseDrawer.Root open={open} onOpenChange={onOpenChange} swipeDirection="right">
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop className={`fixed inset-0 z-40 bg-backdrop ${FADE}`} />
        <BaseDrawer.Viewport className="fixed inset-0 z-40 flex justify-end">
          {/* Named directly: the content's own heading already says it, so no second one. */}
          <BaseDrawer.Popup
            aria-label={title}
            finalFocus={finalFocus ? () => finalFocus() ?? true : undefined}
            className={`relative flex h-full w-full flex-col bg-surface-raised text-ink shadow-xl md:w-[min(48rem,50vw)] md:border-l md:border-line ${SLIDE_RIGHT}`}
          >
            {children}
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  );
}

/** Closes the panel around it, e.g. "Close task". */
export function SidePanelClose({ label }: { label: string }) {
  return (
    <BaseDrawer.Close aria-label={label} className={buttonClass("ghost", "md", "px-2")}>
      <CloseIcon />
    </BaseDrawer.Close>
  );
}
