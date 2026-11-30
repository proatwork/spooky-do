/**
 * Switch a project to another workflow, or link a detached one (feature 009 FR-020, FR-021;
 * contracts/ui-contract.md "Project settings → Workflow"): choose a template, then where each of
 * the project's columns goes, "{column} ({count} tasks) → [the target's columns]", prefilled with
 * the server's default mapping (same name, then same category, then the first column).
 */
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  changeProjectWorkflow,
  projectKeys,
  type WorkflowPreview,
  workflowPreviewQuery,
} from "../../lib/projects";
import { taskKeys } from "../../lib/tasks";
import { templatesQuery, workflowKeys } from "../../lib/workflows";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { ErrorText } from "../ui/field";
import { Select } from "../ui/select";
import { Skeleton } from "../ui/states";

export type MappingMode = "switch" | "link";

/** Invalidated after any change to a project's workflow: its columns, tasks and usage counts. */
export async function refreshAfterWorkflowChange(
  queryClient: QueryClient,
  workspaceId: string,
  key: string,
) {
  // The project first: a detached project's own editor goes once it's linked again. Previews
  // are left alone: one may still be on screen behind the closing dialog.
  await queryClient.invalidateQueries({
    queryKey: projectKeys.all(workspaceId),
    predicate: (q) => q.queryKey[2] !== projectKeys.workflowPreview(workspaceId, key, undefined)[2],
  });
  await queryClient.invalidateQueries({ queryKey: taskKeys.project(workspaceId, key) });
  await queryClient.invalidateQueries({ queryKey: workflowKeys.all });
}

export function MappingDialog({
  workspaceId,
  projectKey,
  mode,
  currentTemplateId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  projectKey: string;
  mode: MappingMode;
  /** Not offered: the project follows it already, or it's the project's own. */
  currentTemplateId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t(mode === "switch" ? "projectWorkflow.switchTitle" : "projectWorkflow.linkTitle")}
    >
      {/* Mounted per opening, so the choice and the preview start fresh each time. */}
      {open ? (
        <MappingBody
          workspaceId={workspaceId}
          projectKey={projectKey}
          mode={mode}
          currentTemplateId={currentTemplateId}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

function MappingBody({
  workspaceId,
  projectKey,
  mode,
  currentTemplateId,
  onClose,
}: {
  workspaceId: string;
  projectKey: string;
  mode: MappingMode;
  currentTemplateId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const templates = useQuery(templatesQuery({ kind: "workspace", workspaceId }));
  const [chosen, setChosen] = useState<string | null>(null);
  const choices = (templates.data?.templates ?? []).filter(
    (x) => x.scope !== "project" && x.id !== currentTemplateId,
  );
  const defaultId = templates.data?.settings.defaultTemplateId;
  const target =
    choices.find((x) => x.id === chosen) ?? choices.find((x) => x.id === defaultId) ?? choices[0];
  const preview = useQuery({
    ...workflowPreviewQuery(workspaceId, projectKey, target?.id),
    enabled: target !== undefined,
  });
  // A preview cached from an earlier opening may name columns the project no longer has; only
  // this opening's answer seeds the mapping.
  const fresh = preview.data && preview.isFetchedAfterMount ? preview.data : undefined;

  return (
    <>
      {!templates.data ? (
        templates.isError ? (
          <ErrorText>{t("common.unexpectedError")}</ErrorText>
        ) : (
          <Skeleton rows={2} />
        )
      ) : !target ? (
        <>
          <p className="text-sm text-muted">{t("projectWorkflow.noOtherTemplates")}</p>
          <DialogActions>
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
          </DialogActions>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Select
            label={t("projectWorkflow.templateLabel")}
            value={target.id}
            onChange={(e) => setChosen(e.target.value)}
          >
            {choices.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
          {fresh && fresh.target.id === target.id ? (
            // Remounted per template, so each choice starts from its own default mapping.
            <MappingForm
              key={target.id}
              workspaceId={workspaceId}
              projectKey={projectKey}
              mode={mode}
              preview={fresh}
              onCancel={onClose}
              onDone={onClose}
            />
          ) : preview.isError ? (
            <ErrorText>
              {preview.error instanceof ApiError
                ? preview.error.message
                : t("common.unexpectedError")}
            </ErrorText>
          ) : (
            <Skeleton rows={3} />
          )}
        </div>
      )}
    </>
  );
}

function MappingForm({
  workspaceId,
  projectKey,
  mode,
  preview: seed,
  onCancel,
  onDone,
}: {
  workspaceId: string;
  projectKey: string;
  mode: MappingMode;
  preview: WorkflowPreview;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const introId = useId();
  // The rows and the mapping both come from the preview the form opened with, so a refetch
  // underneath can't leave a row without a target. A change since then is the server's to refuse.
  const [preview] = useState(seed);
  const targets = preview.target.columns;
  // Every column needs a target (VALIDATION_FAILED otherwise); the server's default covers them.
  const [mapping, setMapping] = useState<Record<string, string>>(() => ({
    ...preview.mapping,
    ...Object.fromEntries(
      preview.columns
        .filter((c) => preview.mapping[c.id] === undefined)
        .map((c) => [c.id, targets[0]?.id ?? ""]),
    ),
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await changeProjectWorkflow(workspaceId, projectKey, {
        action: "link",
        templateId: preview.target.id,
        mapping,
      });
      await refreshAfterWorkflowChange(queryClient, workspaceId, projectKey);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("workflows.couldntSave"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
      <p id={introId} className="text-sm text-ink">
        {t("projectWorkflow.mappingIntro")}
      </p>
      <ul
        aria-label={t("projectWorkflow.mappingLabel")}
        aria-describedby={introId}
        className="flex flex-col gap-2"
      >
        {preview.columns.map((column) => {
          const label = t("projectWorkflow.mappingRow", {
            column: column.name,
            tasks: t("workflows.tasks", { count: column.tasks }),
          });
          return (
            <li
              key={column.id}
              className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-3"
            >
              <span aria-hidden="true" className="text-sm break-words text-ink">
                {label}
              </span>
              <span aria-hidden="true" className="hidden text-muted sm:inline">
                →
              </span>
              <Select
                label={label}
                hideLabel
                value={mapping[column.id]}
                onChange={(e) => setMapping((old) => ({ ...old, [column.id]: e.target.value }))}
              >
                {targets.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <DialogActions>
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" pending={saving}>
          {t(mode === "switch" ? "projectWorkflow.confirmSwitch" : "projectWorkflow.confirmLink")}
        </Button>
      </DialogActions>
    </form>
  );
}
