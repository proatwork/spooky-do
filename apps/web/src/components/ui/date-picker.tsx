/**
 * A calendar date (feature 003 data-model.md `task.due_date`): the native date input, styled like
 * 002's controls, saved as it changes, with a way to clear it.
 */
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./button";
import { CONTROL_CLASS, LABEL_CLASS } from "./field";

export function DatePicker({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL_CLASS}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="date"
          value={value ?? ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value || null)}
          className={`${CONTROL_CLASS} w-auto`}
        />
        {value && !disabled ? (
          <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
            {t("tasks.clearDueDate")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
