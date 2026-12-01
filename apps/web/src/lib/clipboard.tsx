/**
 * Copying to the clipboard (feature 014 research R3). `writeClipboard` is the one call every copy
 * button makes; `useCopy` adds the short status line that menus use ("Link copied", or that the
 * browser blocked it).
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/** How long a copy's status line stays. */
export const COPY_STATUS_MS = 4000;

/** Writes `text` to the clipboard; false when the browser refuses (permissions, insecure page). */
export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** `copy(text, done)` and a polite status line showing `done`, or why it failed. */
export function useCopy(): {
  copy: (text: string, done: string) => Promise<void>;
  status: ReactNode;
} {
  const { t } = useTranslation();
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(text: string, done: string) {
    const ok = await writeClipboard(text);
    setMessage(ok ? done : t("copy.blocked"));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), COPY_STATUS_MS);
  }

  // Only while there's something to say: a thread of comments shouldn't hold dozens of empty
  // live regions.
  const status = message ? (
    <span role="status" className="text-xs text-muted">
      {message}
    </span>
  ) : null;
  return { copy, status };
}
