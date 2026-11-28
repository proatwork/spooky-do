/**
 * A field shown as text and edited in place (feature 003 FR-009; contracts/ui-contract.md):
 * "Edit" or a click opens it, Enter or leaving saves, Escape cancels. A failed save puts the old
 * value back and says so. No Save button.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CONTROL_CLASS, ErrorText } from "./field";
import { useSaveOnUnmount } from "./save-on-unmount";

export function InlineText({
  label,
  value,
  onSave,
  readOnly = false,
  maxLength,
  display,
}: {
  /** The field's name, e.g. "Title". */
  label: string;
  value: string;
  /** Rejects with the sentence to show when it couldn't save. */
  onSave: (value: string) => Promise<void>;
  readOnly?: boolean;
  maxLength?: number;
  /** How the value looks when not editing, e.g. inside an `h1`. */
  display: (value: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) {
      setShown(value);
      setDraft(value);
    }
  }, [value, editing]);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  // Closing the task drawer mid-edit keeps the edit, as leaving the field does (feature 005).
  useSaveOnUnmount(editing, draft.trim(), value, onSave);

  async function save() {
    setEditing(false);
    const next = draft.trim();
    if (!next || next === value) {
      setDraft(value);
      return;
    }
    setShown(next);
    setError(null);
    try {
      await onSave(next);
    } catch (e) {
      setShown(value);
      setDraft(value);
      setError(e instanceof Error && e.message ? e.message : t("tasks.saveFailed"));
    }
  }

  if (editing) {
    return (
      <input
        ref={input}
        aria-label={label}
        value={draft}
        maxLength={maxLength}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            // Cancels the edit only; a drawer or dialog around it stays open.
            e.stopPropagation();
            setDraft(value);
            setEditing(false);
          }
        }}
        className={`${CONTROL_CLASS} text-xl font-semibold`}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">{display(shown)}</div>
        {readOnly ? null : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-7 shrink-0 rounded-md px-2 text-sm text-muted hover:bg-hover"
          >
            {t("tasks.edit", { field: label })}
          </button>
        )}
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </div>
  );
}
