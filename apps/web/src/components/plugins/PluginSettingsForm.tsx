/**
 * A plugin's settings form (feature 011 User Story 1; FR-004), built from its manifest's fields:
 * text, url, secret (write-only: "Saved. Enter a new value to replace it."), select and boolean.
 * Required fields must be filled; the server's per-field refusals show under their field.
 * Generated fields (a webhook's signing secret, feature 012) are the core's to fill, so they're
 * left out. Multi-instance plugins add their name, events and projects through `extra`.
 */
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  editableFields,
  type Installation,
  initialSettings,
  missingRequired,
  type SettingField,
  type SettingsInput,
  type SettingsValues,
  secretIsSet,
  settingsBody,
} from "../../lib/plugins";
import { Button } from "../ui/button";
import { DialogActions } from "../ui/dialog";
import { ErrorText, Field } from "../ui/field";
import { Select } from "../ui/select";
import { Switch } from "../ui/switch";

type Errors = Record<string, string>;
/** Where a refusal not tied to a field is shown. */
const FORM_ERROR = "";
/** Server validation issues name the field as `settings.<key>`. */
const SETTINGS_PATH = "settings.";
const INPUT_TYPES: Record<Exclude<SettingField["type"], "select" | "boolean">, string> = {
  text: "text",
  url: "url",
  secret: "password",
};

function serverErrors(e: ApiError, fieldMessage: string): Errors {
  const issues = (e.details.issues ?? []) as { path?: string | (string | number)[] }[];
  const out: Errors = {};
  for (const issue of issues) {
    const path = Array.isArray(issue.path) ? issue.path.join(".") : (issue.path ?? "");
    if (path.startsWith(SETTINGS_PATH)) out[path.slice(SETTINGS_PATH.length)] = fieldMessage;
  }
  return Object.keys(out).length > 0 ? out : { [FORM_ERROR]: e.message };
}

export function PluginSettingsForm({
  fields: allFields,
  installation,
  intro,
  extra,
  beforeSubmit,
  formError,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  fields: readonly SettingField[];
  /** The installation whose settings change; none when installing. */
  installation?: Installation | undefined;
  /** Shown above the fields, e.g. the permissions sentence. */
  intro?: ReactNode;
  /** More fields, kept by the caller, shown first (012: name, events, projects). */
  extra?: ReactNode;
  /** The caller's own check of `extra`; false stops the submit. */
  beforeSubmit?: () => boolean;
  /** Turns a refusal not tied to a settings field into a sentence, or null for the default. */
  formError?: (error: ApiError) => string | null;
  submitLabel: string;
  /** Rejects with an ApiError to show; resolves when saved. */
  onSubmit: (settings: SettingsInput) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const fields = editableFields(allFields);
  const [values, setValues] = useState<SettingsValues>(() => initialSettings(fields, installation));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const errorIdBase = useId();
  const errorId = (key: string) => `${errorIdBase}-${key}`;
  /** A field's error goes once it's edited again. */
  const set = (key: string, value: string | boolean) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors(({ [key]: _, ...rest }) => rest);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const missing = missingRequired(fields, values, installation);
    setErrors(Object.fromEntries(missing.map((key) => [key, t("plugins.required")])));
    const extraOk = beforeSubmit ? beforeSubmit() : true;
    if (missing.length > 0 || !extraOk) return;
    setSaving(true);
    try {
      await onSubmit(settingsBody(fields, values, installation));
    } catch (err) {
      if (!(err instanceof ApiError)) setErrors({ [FORM_ERROR]: t("common.unexpectedError") });
      else if (err.code === "VALIDATION_FAILED") {
        setErrors(serverErrors(err, t("plugins.fieldInvalid")));
      } else if (err.code === "UNSAFE_URL") {
        // The server's sentence says what's wrong with the address; show it under the field.
        setErrors(serverErrors(err, err.message));
      } else setErrors({ [FORM_ERROR]: formError?.(err) ?? err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
      {intro}
      {extra}
      {fields.length === 0 && installation && !extra ? (
        <p className="text-sm text-muted">{t("plugins.noSettings")}</p>
      ) : null}
      {fields.map((field) => {
        const value = values[field.key];
        const error = errors[field.key];
        if (field.type === "boolean") {
          return (
            <div key={field.key} className="flex flex-col gap-1.5">
              <Switch
                label={field.label}
                checked={value === true}
                onCheckedChange={(checked) => set(field.key, checked)}
                describedBy={error ? errorId(field.key) : undefined}
              />
              {error ? <ErrorText id={errorId(field.key)}>{error}</ErrorText> : null}
            </div>
          );
        }
        if (field.type === "select") {
          return (
            <div key={field.key} className="flex flex-col gap-1.5">
              <Select
                label={field.label}
                required={field.required}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId(field.key) : undefined}
                value={typeof value === "string" ? value : ""}
                onChange={(e) => set(field.key, e.target.value)}
              >
                <option value="">{t("plugins.choose")}</option>
                {(field.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
              {error ? <ErrorText id={errorId(field.key)}>{error}</ErrorText> : null}
            </div>
          );
        }
        const secretSet = field.type === "secret" && secretIsSet(installation, field.key);
        return (
          <Field
            key={field.key}
            label={field.label}
            type={INPUT_TYPES[field.type]}
            autoComplete={field.type === "secret" ? "new-password" : "off"}
            required={field.required}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => set(field.key, e.target.value)}
            error={error}
            hint={secretSet ? t("plugins.secretSaved") : undefined}
          />
        );
      })}
      {errors[FORM_ERROR] ? <ErrorText>{errors[FORM_ERROR]}</ErrorText> : null}
      <DialogActions>
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" pending={saving}>
          {submitLabel}
        </Button>
      </DialogActions>
    </form>
  );
}
