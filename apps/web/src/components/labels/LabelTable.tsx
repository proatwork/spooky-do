/**
 * The workspace's labels as a table (feature 009 User Story 2, FR-003, FR-007; contracts/
 * ui-contract.md "Workspace → Labels"): each label's chip and how many live tasks use it. Members
 * and Admins rename a label in place (Enter saves, Escape cancels) and pick its colour from the
 * presets; only Admins delete, after a confirmation that says how many tasks lose it.
 */
import { type ColorPreset, labelNameSchema, MAX_LABEL_NAME_LENGTH } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { type LabelWithCount, labelKeys, updateLabel } from "../../lib/labels";
import { buttonClass } from "../ui/button";
import { CONTROL_CLASS, ErrorText } from "../ui/field";
import { ColorMenu, usePresetName } from "../ui/swatch";
import { LabelChip } from "./LabelChips";

/** The sentence for a failed label write: name taken (with the name tried), or the server's. */
export function useLabelError() {
  const { t } = useTranslation();
  return (error: unknown, name: string) => {
    // The server's sentence doesn't carry the name; the spec's does (Communication "Name taken").
    if (error instanceof ApiError && error.code === "LABEL_NAME_TAKEN") {
      return t("labels.nameTaken", { name });
    }
    return error instanceof ApiError ? error.message : t("workflows.couldntSave");
  };
}

export function LabelTable({
  workspaceId,
  labels,
  canEdit,
  canDelete,
  onDelete,
}: {
  workspaceId: string;
  labels: readonly LabelWithCount[];
  /** Members and Admins of an active workspace. */
  canEdit: boolean;
  /** Admins only (FR-003). */
  canDelete: boolean;
  onDelete: (label: LabelWithCount) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface-raised">
      <table className="w-full text-left text-sm text-ink">
        <caption className="sr-only">{t("labels.heading")}</caption>
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              {t("labels.tableName")}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {t("labels.tableTasks")}
            </th>
            {canEdit ? (
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">{t("labels.tableActions")}</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {labels.map((label) => (
            <LabelRow
              key={label.id}
              workspaceId={workspaceId}
              label={label}
              canEdit={canEdit}
              canDelete={canDelete}
              onDelete={() => onDelete(label)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LabelRow({
  workspaceId,
  label,
  canEdit,
  canDelete,
  onDelete,
}: {
  workspaceId: string;
  label: LabelWithCount;
  canEdit: boolean;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const presetName = usePresetName();
  const labelError = useLabelError();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(label.name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  /** Set once the field closed (Enter, Escape or leaving it), so nothing closes it twice. */
  const settled = useRef(false);
  /** Gives focus back to "Rename" once the field closes by key; leaving it keeps focus away. */
  const refocus = useRef(false);
  useEffect(() => {
    if (renaming || !refocus.current) return;
    refocus.current = false;
    renameButton.current?.focus();
  }, [renaming]);

  async function save(patch: { name?: string; color?: ColorPreset }) {
    if (saving) return false;
    setError(null);
    setSaving(true);
    try {
      await updateLabel(workspaceId, label.id, patch);
      await queryClient.invalidateQueries({ queryKey: labelKeys.all(workspaceId) });
      return true;
    } catch (e) {
      setError(labelError(e, patch.name ?? label.name));
      return false;
    } finally {
      setSaving(false);
    }
  }

  function close(byKey: boolean) {
    if (settled.current) return;
    settled.current = true;
    refocus.current = byKey;
    setError(null);
    setRenaming(false);
  }

  /** Enter saves (ui-contract); the field stays open with the reason when it can't. */
  async function rename() {
    if (saving) return;
    const parsed = labelNameSchema.safeParse(draft);
    if (!parsed.success) {
      setError(t("labels.nameInvalid", { max: MAX_LABEL_NAME_LENGTH }));
      return;
    }
    if (parsed.data === label.name) {
      close(true);
      return;
    }
    if (await save({ name: parsed.data })) close(true);
  }

  return (
    <tr className="border-t border-line align-middle">
      <td className="px-3 py-2">
        {renaming ? (
          <div className="flex max-w-xs flex-col gap-1">
            <input
              aria-label={t("labels.renameField", { label: label.name })}
              aria-invalid={error ? true : undefined}
              // biome-ignore lint/a11y/noAutofocus: opened by "Rename", so focus belongs in the field.
              autoFocus
              value={draft}
              maxLength={MAX_LABEL_NAME_LENGTH}
              aria-busy={saving || undefined}
              onChange={(e) => setDraft(e.target.value)}
              // Leaving the field cancels, as Escape does, without pulling focus back.
              onBlur={() => close(false)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  void rename();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  close(true);
                }
              }}
              className={CONTROL_CLASS}
            />
          </div>
        ) : (
          <LabelChip label={label} />
        )}
        {error ? (
          <div className="mt-1">
            <ErrorText>{error}</ErrorText>
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2 tabular-nums text-muted">{label.taskCount ?? 0}</td>
      {canEdit ? (
        <td className="px-3 py-2">
          <div className="flex flex-wrap items-center justify-end gap-1">
            {renaming ? null : (
              // A plain button styled as one, so focus can come back to it after renaming.
              <button
                type="button"
                ref={renameButton}
                className={buttonClass("ghost", "sm")}
                aria-label={t("labels.renameOf", { label: label.name })}
                onClick={() => {
                  settled.current = false;
                  setDraft(label.name);
                  setError(null);
                  setRenaming(true);
                }}
              >
                {t("labels.rename")}
              </button>
            )}
            <ColorMenu
              value={label.color}
              onChange={(color) => void save({ color })}
              ariaLabel={t("labels.colorOf", { label: label.name, color: presetName(label.color) })}
            />
            {canDelete ? (
              <button
                type="button"
                className={buttonClass("ghost", "sm")}
                aria-label={t("labels.deleteOf", { label: label.name })}
                onClick={onDelete}
              >
                {t("labels.delete")}
              </button>
            ) : null}
          </div>
        </td>
      ) : null}
    </tr>
  );
}
