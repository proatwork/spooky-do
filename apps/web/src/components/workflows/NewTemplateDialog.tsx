/**
 * "New template" (spec User Story 3 scenario 1, FR-010): a name and the template to start from,
 * the default preselected. "Copy to this workspace" opens it with a company template chosen and
 * its name filled in.
 */
import { MAX_TEMPLATE_NAME_LENGTH, templateNameSchema } from "@ppm/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import type { Template } from "../../lib/workflows";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { ErrorText, Field } from "../ui/field";
import { Select } from "../ui/select";

export function NewTemplateDialog({
  open,
  onOpenChange,
  templates,
  fromTemplateId,
  initialName = "",
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What it can start from. */
  templates: readonly Template[];
  /** Preselected in "Start from". */
  fromTemplateId: string;
  initialName?: string;
  /** Rejects with the sentence to show; resolves once created. */
  onCreate: (body: { name: string; fromTemplateId: string }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [from, setFrom] = useState(fromTemplateId);
  const [nameError, setNameError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Each opening starts from what the caller chose.
  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setFrom(fromTemplateId);
    setNameError(undefined);
    setError(null);
  }, [open, initialName, fromTemplateId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = templateNameSchema.safeParse(name);
    if (!parsed.success) {
      setNameError(t("workflows.nameInvalid", { max: MAX_TEMPLATE_NAME_LENGTH }));
      return;
    }
    setNameError(undefined);
    setError(null);
    setBusy(true);
    try {
      await onCreate({ name: parsed.data, fromTemplateId: from });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("workflows.newTemplate")}>
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field
          label={t("workflows.nameLabel")}
          value={name}
          maxLength={MAX_TEMPLATE_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
        />
        <Select
          label={t("workflows.startFrom")}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        >
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </Select>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <DialogActions>
          <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" pending={busy}>
            {t("workflows.create")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
