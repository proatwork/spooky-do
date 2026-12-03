import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../../../components/ui/button";
import { ErrorText } from "../../../../../../components/ui/field";
import { SectionHeading } from "../../../../../../components/ui/page-header";
import { Select } from "../../../../../../components/ui/select";
import { SettingsSection } from "../../../../../../components/ui/settings-section";
import { EmptyState, ErrorState, Skeleton } from "../../../../../../components/ui/states";
import { Switch } from "../../../../../../components/ui/switch";
import { NewTemplateDialog } from "../../../../../../components/workflows/NewTemplateDialog";
import { TemplateCard } from "../../../../../../components/workflows/TemplateCard";
import { ApiError } from "../../../../../../lib/api";
import { useProjectAccess } from "../../../../../../lib/me";
import {
  setWorkspaceWorkflow,
  type Template,
  type TemplateList,
  templatesQuery,
  useCreateTemplate,
  type WorkflowView,
  workflowKeys,
} from "../../../../../../lib/workflows";

/**
 * A workspace's workflows (feature 009 User Stories 3 and 5; contracts/ui-contract.md "Workspace
 * → Workflows"): every member sees the templates, the workspace's own then the company's.
 * Admins also get the defaults, "New template", "Make default" and, on company templates, "Copy
 * to this workspace". Archived workspaces are read-only.
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/workflows/")({
  component: WorkflowsPage,
});

/** "New template" is either a fresh copy or a copy of one company template. */
type Creating = { from: string; name: string } | null;

function WorkflowsPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const view: WorkflowView = { kind: "workspace", workspaceId: id };
  const list = useQuery(templatesQuery(view));
  const { workspace, isAdmin } = useProjectAccess(id);
  const create = useCreateTemplate(view);
  const [creating, setCreating] = useState<Creating>(null);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  /** The card whose "Make default" is being saved; the others wait for it. */
  const [makingDefault, setMakingDefault] = useState<string | null>(null);

  if (!workspace) return null;
  const data = list.data;

  async function makeDefault(template: Template) {
    setError(null);
    setMakingDefault(template.id);
    try {
      await setWorkspaceWorkflow(id, { defaultTemplateId: template.id });
      await queryClient.invalidateQueries({ queryKey: workflowKeys.list(view) });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
    } finally {
      setMakingDefault(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <SectionHeading
          action={
            isAdmin && data ? (
              <Button
                onClick={() => setCreating({ from: data.settings.defaultTemplateId, name: "" })}
              >
                {t("workflows.newTemplate")}
              </Button>
            ) : null
          }
        >
          {t("workflows.title")}
        </SectionHeading>
        <p className="max-w-[70ch] text-sm text-muted">{t("workflows.intro")}</p>
      </section>
      {list.isError && !data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => list.refetch()}
          retrying={list.isFetching}
        />
      ) : !data ? (
        <Skeleton rows={3} />
      ) : (
        <>
          {isAdmin ? <DefaultsSection workspaceId={id} data={data} /> : null}
          {error ? <ErrorText>{error}</ErrorText> : null}
          {data.templates.length === 0 ? (
            <EmptyState>{t("workflows.empty")}</EmptyState>
          ) : (
            <ul aria-label={t("workflows.templatesLabel")} className="flex flex-col gap-3">
              {data.templates.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  headingLevel={3}
                  isDefault={template.isWorkspaceDefault === true}
                  name={
                    <Link
                      to="/settings/workspace/$id/workflows/$templateId"
                      params={{ id, templateId: template.id }}
                      className="underline-offset-2 hover:underline"
                    >
                      {template.name}
                    </Link>
                  }
                  actions={
                    isAdmin ? (
                      <>
                        {template.scope === "company" ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setCreating({ from: template.id, name: template.name })}
                          >
                            {t("workflows.copyToWorkspace")}
                          </Button>
                        ) : null}
                        {template.isWorkspaceDefault ? null : (
                          <Button
                            variant="secondary"
                            size="sm"
                            pending={makingDefault === template.id}
                            disabled={makingDefault !== null && makingDefault !== template.id}
                            onClick={() => void makeDefault(template)}
                          >
                            {t("workflows.makeDefault")}
                          </Button>
                        )}
                      </>
                    ) : null
                  }
                />
              ))}
            </ul>
          )}
          <NewTemplateDialog
            open={creating !== null}
            onOpenChange={(open) => (open ? undefined : setCreating(null))}
            templates={data.templates}
            fromTemplateId={creating?.from ?? data.settings.defaultTemplateId}
            initialName={creating?.name ?? ""}
            onCreate={async (body) => {
              const template = await create(body);
              void navigate({
                to: "/settings/workspace/$id/workflows/$templateId",
                params: { id, templateId: template.id },
              });
            }}
          />
        </>
      )}
    </div>
  );
}

/** The `null` default: follow the company default (FR-017). */
const COMPANY_DEFAULT = "";

/** The workspace's default workflow and the detach lock (FR-009, FR-022). */
function DefaultsSection({ workspaceId, data }: { workspaceId: string; data: TemplateList }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const hintId = useId();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { settings } = data;
  const companyDefault = data.templates.find((x) => x.isCompanyDefault);

  async function save(body: { defaultTemplateId?: string | null; allowDetach?: boolean }) {
    setError(null);
    setSaved(false);
    try {
      const next = await setWorkspaceWorkflow(workspaceId, body);
      const view: WorkflowView = { kind: "workspace", workspaceId };
      queryClient.setQueryData<TemplateList>(workflowKeys.list(view), (old) =>
        old ? { ...old, settings: next } : old,
      );
      // The "Default" badges follow.
      await queryClient.invalidateQueries({ queryKey: workflowKeys.list(view) });
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
    }
  }

  return (
    <SettingsSection
      title={t("workflows.settingsTitle")}
      description={t("workflows.settingsDescription")}
    >
      <div className="max-w-md">
        <Select
          label={t("workflows.defaultLabel")}
          value={settings.inheritsCompanyDefault ? COMPANY_DEFAULT : settings.defaultTemplateId}
          onChange={(e) =>
            void save({
              defaultTemplateId: e.target.value === COMPANY_DEFAULT ? null : e.target.value,
            })
          }
        >
          <option value={COMPANY_DEFAULT}>
            {t("workflows.companyDefault", { name: companyDefault?.name ?? "" })}
          </option>
          {data.templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <Switch
          label={t("workflows.allowDetach")}
          checked={settings.allowDetach}
          onCheckedChange={(allowDetach) => void save({ allowDetach })}
          describedBy={hintId}
        />
        <p id={hintId} className="text-sm text-muted">
          {t("workflows.allowDetachHint")}
        </p>
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <p role="status" className="text-sm text-ink">
        {saved ? t("common.saved") : null}
      </p>
    </SettingsSection>
  );
}
