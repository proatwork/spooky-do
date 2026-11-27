/**
 * Choosing a file with a button styled like the others (feature 002 FR-014): "Choose image", then
 * the chosen file's name or "No image chosen". The real file input stays in the page, visually
 * hidden, so its label and `setInputFiles` keep working.
 */
import { type InputHTMLAttributes, type ReactNode, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { buttonClass } from "./button";
import { LABEL_CLASS } from "./field";

export function FileButton({
  label,
  fileName,
  disabled,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** The input's accessible name, e.g. "Avatar (optional)". */
  label: ReactNode;
  /** The chosen file's name, if any. */
  fileName: string | null | undefined;
}) {
  const { t } = useTranslation();
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL_CLASS}>
        {label}
      </label>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <input
          ref={ref}
          id={id}
          type="file"
          disabled={disabled}
          className="peer sr-only"
          {...input}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          disabled={disabled}
          onClick={() => ref.current?.click()}
          className={buttonClass(
            "secondary",
            "md",
            "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus",
          )}
        >
          {t("common.chooseImage")}
        </button>
        <span className="min-w-0 truncate text-sm text-muted">
          {fileName || t("common.noImageChosen")}
        </span>
      </div>
    </div>
  );
}
