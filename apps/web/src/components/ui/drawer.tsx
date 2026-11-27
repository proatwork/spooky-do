/**
 * A side drawer (Base UI Drawer; feature 002 FR-006): focus stays inside it; Escape, a tap
 * outside it or "Close menu" closes it, and focus returns to the button that opened it.
 */
import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import type { ReactNode } from "react";
import { CloseIcon } from "../icons";
import { buttonClass } from "./button";

const FADE =
  "transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";
const SLIDE =
  "transition-transform duration-200 data-[starting-style]:-translate-x-full data-[ending-style]:-translate-x-full";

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
