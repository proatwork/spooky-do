import { useEffect, useRef } from "react";

/**
 * Saves an in-place edit that's still open when its field goes away, e.g. because the task drawer
 * closed (feature 005 spec Edge Cases "Unsaved edits"). An unchanged draft isn't saved, nor an
 * empty one unless `allowEmpty`.
 */
export function useSaveOnUnmount(
  editing: boolean,
  draft: string,
  value: string,
  onSave: (value: string) => Promise<void>,
  /** A description may be cleared; a title may not. */
  allowEmpty = false,
) {
  const latest = useRef({ editing, draft, value, onSave, allowEmpty });
  latest.current = { editing, draft, value, onSave, allowEmpty };
  useEffect(
    () => () => {
      const { editing, draft, value, onSave, allowEmpty } = latest.current;
      // Nowhere is left to show a failure; the next load shows what was saved.
      if (editing && (draft || allowEmpty) && draft !== value) {
        void onSave(draft).catch(() => undefined);
      }
    },
    [],
  );
}
