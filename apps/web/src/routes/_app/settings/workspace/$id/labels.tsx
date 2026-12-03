import {
  type ColorPreset,
  DEFAULT_COLOR,
  labelNameSchema,
  MAX_LABEL_NAME_LENGTH,
  MAX_LABELS_PER_WORKSPACE,
} from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { LabelTable, useLabelError } from "../../../../../components/labels/LabelTable";
import { Button } from "../../../../../components/ui/button";
import { ConfirmDialog } from "../../../../../components/ui/confirm-dialog";
import { Dialog, DialogActions } from "../../../../../components/ui/dialog";
import { Field, LABEL_CLASS } from "../../../../../components/ui/field";
import { SectionHeading } from "../../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../../components/ui/states";
import { ColorMenu, usePresetName } from "../../../../../components/ui/swatch";
import { ApiError } from "../../../../../lib/api";
import {
  createLabel,
  deleteLabel,
  type LabelWithCount,
  labelKeys,
  labelsQuery,
} from "../../../../../lib/labels";
import { useProjectAccess } from "../../../../../lib/me";

/**
 * The workspace's labels (feature 009 User Story 2; contracts/ui-contract.md "Workspace →
 * Labels"): every member sees them with their task counts. Members and Admins create, rename and
 * recolour; Admins also delete (FR-003). Viewers and archived workspaces read only (FR-008).
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/labels")({
  component: LabelsPage,
});

function LabelsPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const labels = useQuery(labelsQuery(id));
  const { workspace, canEdit, isAdmin } = useProjectAccess(id);
  const [creating, setCreating] = useState(false);
  /** The label asked about; kept while the confirmation closes, so its sentence doesn't empty. */
  const [deleting, setDeleting] = useState<LabelWithCount | null>(null);
  const [confirming, setConfirming] = useState(false);
  const limitId = useId();
  if (!workspace) return null;
  const data = labels.data;
  const atLimit = (data?.length ?? 0) >= MAX_LABELS_PER_WORKSPACE;

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        action={
          canEdit && data ? (
            <div className="flex flex-col items-end gap-1">
              <Button
                disabled={atLimit}
                aria-describedby={atLimit ? limitId : undefined}
                onClick={() => setCreating(true)}
              >
                {t("labels.new")}
              </Button>
              {atLimit ? (
                <p id={limitId} className="max-w-xs text-right text-sm text-muted">
                  {t("labels.workspaceLimit", { max: MAX_LABELS_PER_WORKSPACE })}
                </p>
              ) : null}
            </div>
          ) : null
        }
      >
        {t("labels.heading")}
      </SectionHeading>
      {labels.isError && !data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => labels.refetch()}
          retrying={labels.isFetching}
        />
      ) : !data ? (
        <Skeleton rows={3} />
      ) : data.length === 0 ? (
        <EmptyState>{t("labels.empty")}</EmptyState>
      ) : (
        <LabelTable
          workspaceId={id}
          labels={data}
          canEdit={canEdit}
          canDelete={isAdmin}
          onDelete={(label) => {
            setDeleting(label);
            setConfirming(true);
          }}
        />
      )}
      {canEdit ? (
        <NewLabelDialog workspaceId={id} open={creating} onOpenChange={setCreating} />
      ) : null}
      {isAdmin ? (
        <ConfirmDialog
          open={confirming}
          danger
          onOpenChange={setConfirming}
          title={t("labels.deleteTitle", { label: deleting?.name ?? "" })}
          message={t("labels.deleteConfirm", {
            label: deleting?.name ?? "",
            count: deleting?.taskCount ?? 0,
          })}
          confirmLabel={t("labels.deleteLabel")}
          onConfirm={async () => {
            if (!deleting) return;
            try {
              await deleteLabel(id, deleting.id);
            } catch (e) {
              throw new Error(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
            }
            await queryClient.invalidateQueries({ queryKey: labelKeys.all(id) });
          }}
        />
      ) : null}
    </section>
  );
}

/** "New label": a name and a preset colour (FR-001). */
function NewLabelDialog({
  workspaceId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const presetName = usePresetName();
  const labelError = useLabelError();
  const [name, setName] = useState("");
  const [color, setColor] = useState<ColorPreset>(DEFAULT_COLOR);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function change(next: boolean) {
    if (!next) {
      setName("");
      setColor(DEFAULT_COLOR);
      setError(null);
    }
    onOpenChange(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = labelNameSchema.safeParse(name);
    if (!parsed.success) {
      setError(t("labels.nameInvalid", { max: MAX_LABEL_NAME_LENGTH }));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createLabel(workspaceId, { name: parsed.data, color });
      await queryClient.invalidateQueries({ queryKey: labelKeys.all(workspaceId) });
      change(false);
    } catch (err) {
      setError(labelError(err, parsed.data));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={change} title={t("labels.newTitle")}>
      <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
        <Field
          label={t("labels.nameLabel")}
          autoComplete="off"
          maxLength={MAX_LABEL_NAME_LENGTH}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error ?? undefined}
        />
        <div className="flex items-center gap-2">
          <span className={LABEL_CLASS}>{t("labels.colorLabel")}</span>
          <ColorMenu
            value={color}
            onChange={setColor}
            ariaLabel={t("labels.colorPick", { color: presetName(color) })}
          />
        </div>
        <DialogActions>
          <Button variant="secondary" disabled={saving} onClick={() => change(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" pending={saving}>
            {t("labels.createLabel")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
