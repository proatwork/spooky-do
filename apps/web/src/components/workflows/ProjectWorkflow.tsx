/**
 * Project settings → Workflow (feature 009 User Stories 6 #3 and 7; FR-020, FR-022;
 * contracts/ui-contract.md "Project settings → Workflow"). Everyone sees which workflow the project
 * follows, or that it has its own columns. Workspace Admins of an active project also get:
 * linked, "Switch workflow…" and "Use its own columns" (unavailable, with the reason, while the
 * workspace locks detaching); detached, the template editor for its own columns and "Link to a
 * workflow…".
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { changeProjectWorkflow, type ProjectWithColumns } from "../../lib/projects";
import { templateQuery, templatesQuery, type WorkflowView } from "../../lib/workflows";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { SettingsSection } from "../ui/settings-section";
import { ErrorState, Skeleton } from "../ui/states";
import { MappingDialog, refreshAfterWorkflowChange } from "./MappingDialog";
import { TemplateEditor } from "./TemplateEditor";

/** Stands in for the template's name, so the name can be a link inside the sentence. */
const NAME_MARK = "\u0000";

export function ProjectWorkflow({
  workspaceId,
  data,
  isAdmin,
}: {
  workspaceId: string;
  data: ProjectWithColumns;
  /** A workspace Admin of an active workspace (FR-020); Members only read (US7 #6). */
  isAdmin: boolean;
}) {
  const { t } = useTranslation();
  const { project, template } = data;
  const detached = template.scope === "project";
  // An archived project can't change workflow (PROJECT_ARCHIVED).
  const canChange = isAdmin && project.archivedAt === null;
  const [before = "", after = ""] = t("projectWorkflow.uses", { template: NAME_MARK }).split(
    NAME_MARK,
  );

  return (
    <SettingsSection title={t("projectWorkflow.title")} description={t("projectWorkflow.intro")}>
      <p className="text-sm text-ink">
        {detached ? (
          t("projectWorkflow.ownColumns")
        ) : (
          <>
            {before}
            <Link
              to="/settings/workspace/$id/workflows/$templateId"
              params={{ id: workspaceId, templateId: template.id }}
              className="font-medium underline underline-offset-2"
            >
              {template.name}
            </Link>
            {after}
          </>
        )}
      </p>
      {canChange ? (
        detached ? (
          <DetachedActions workspaceId={workspaceId} data={data} />
        ) : (
          <LinkedActions workspaceId={workspaceId} data={data} />
        )
      ) : null}
    </SettingsSection>
  );
}

function LinkedActions({ workspaceId, data }: { workspaceId: string; data: ProjectWithColumns }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const lockId = useId();
  const { project, template } = data;
  const settings = useQuery(templatesQuery({ kind: "workspace", workspaceId })).data?.settings;
  const locked = settings?.allowDetach === false;
  const [switching, setSwitching] = useState(false);
  const [detaching, setDetaching] = useState(false);

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => setSwitching(true)}>
          {t("projectWorkflow.switch")}
        </Button>
        <Button
          variant="secondary"
          // Unknown (not loaded) counts as unlocked: the server still refuses with DETACH_LOCKED,
          // and the confirmation shows its sentence.
          disabled={locked}
          aria-describedby={locked ? lockId : undefined}
          onClick={() => setDetaching(true)}
        >
          {t("projectWorkflow.detach")}
        </Button>
      </div>
      {locked ? (
        <p id={lockId} className="max-w-[60ch] text-sm text-muted">
          {t("projectWorkflow.detachLocked")}
        </p>
      ) : null}
      <MappingDialog
        workspaceId={workspaceId}
        projectKey={project.key}
        mode="switch"
        currentTemplateId={template.id}
        open={switching}
        onOpenChange={setSwitching}
      />
      <ConfirmDialog
        open={detaching}
        onOpenChange={setDetaching}
        title={t("projectWorkflow.detach")}
        message={t("projectWorkflow.detachConfirm", { template: template.name })}
        confirmLabel={t("projectWorkflow.detach")}
        onConfirm={async () => {
          try {
            await changeProjectWorkflow(workspaceId, project.key, { action: "detach" });
          } catch (e) {
            throw new Error(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
          }
          await refreshAfterWorkflowChange(queryClient, workspaceId, project.key);
        }}
      />
    </div>
  );
}

function DetachedActions({ workspaceId, data }: { workspaceId: string; data: ProjectWithColumns }) {
  const { t } = useTranslation();
  const { project, template } = data;
  const view: WorkflowView = { kind: "workspace", workspaceId };
  const own = useQuery(templateQuery(view, template.id));
  const [linking, setLinking] = useState(false);

  return (
    <div className="flex flex-col items-start gap-6">
      <div className="w-full">
        {own.data ? (
          <TemplateEditor
            key={own.data.id}
            view={view}
            template={own.data}
            editable
            headingLevel={3}
            // A project's own columns can't be deleted, only linked away (contracts "Detached").
            onDeleted={() => undefined}
          />
        ) : own.isError ? (
          <ErrorState
            message={
              own.error instanceof ApiError ? own.error.message : t("common.unexpectedError")
            }
            onRetry={() => own.refetch()}
            retrying={own.isFetching}
          />
        ) : (
          <Skeleton rows={3} />
        )}
      </div>
      <Button variant="secondary" onClick={() => setLinking(true)}>
        {t("projectWorkflow.link")}
      </Button>
      <MappingDialog
        workspaceId={workspaceId}
        projectKey={project.key}
        mode="link"
        currentTemplateId={template.id}
        open={linking}
        onOpenChange={setLinking}
      />
    </div>
  );
}
