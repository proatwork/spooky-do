import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BackIcon } from "../../../../../../components/icons";
import { Button } from "../../../../../../components/ui/button";
import { ErrorState, Skeleton } from "../../../../../../components/ui/states";
import { NewTemplateDialog } from "../../../../../../components/workflows/NewTemplateDialog";
import { TemplateEditor } from "../../../../../../components/workflows/TemplateEditor";
import { ApiError } from "../../../../../../lib/api";
import { useProjectAccess } from "../../../../../../lib/me";
import {
  type Template,
  templateQuery,
  templatesQuery,
  useCreateTemplate,
  type WorkflowView,
} from "../../../../../../lib/workflows";

/**
 * One template, seen from a workspace (contracts/ui-contract.md "Template editor"). Its Admins
 * edit the workspace's own templates; Members, archived workspaces and company templates get it
 * read-only, company ones with the notice and, for Admins, "Copy to this workspace".
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/workflows/$templateId")({
  component: WorkspaceTemplatePage,
});

function WorkspaceTemplatePage() {
  const { t } = useTranslation();
  const { id, templateId } = Route.useParams();
  const navigate = useNavigate();
  const view: WorkflowView = { kind: "workspace", workspaceId: id };
  const query = useQuery(templateQuery(view, templateId));
  const { isAdmin } = useProjectAccess(id);
  const template = query.data;

  const back = (
    <Link
      to="/settings/workspace/$id/workflows"
      params={{ id }}
      className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"
    >
      <BackIcon />
      {t("workflows.allWorkflows")}
    </Link>
  );

  if (query.isError && !template) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="flex flex-col gap-4">
        {back}
        <ErrorState
          message={notFound ? t("common.notFound") : t("common.unexpectedError")}
          onRetry={notFound ? undefined : () => query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }
  if (!template) return <Skeleton rows={4} />;
  const isCompany = template.scope === "company";

  return (
    <div className="flex flex-col gap-4">
      {back}
      <TemplateEditor
        key={template.id}
        view={view}
        template={template}
        editable={isAdmin && !isCompany}
        headingLevel={2}
        notice={
          isCompany ? <CompanyNotice view={view} template={template} canCopy={isAdmin} /> : null
        }
        onDeleted={() => void navigate({ to: "/settings/workspace/$id/workflows", params: { id } })}
      />
    </div>
  );
}

/** Company templates are changed in Admin; a workspace Admin can copy one (spec US5 #3). */
function CompanyNotice({
  view,
  template,
  canCopy,
}: {
  view: Extract<WorkflowView, { kind: "workspace" }>;
  template: Template;
  canCopy: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [copying, setCopying] = useState(false);
  const list = useQuery({ ...templatesQuery(view), enabled: canCopy });
  const create = useCreateTemplate(view);
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-line bg-notice px-3 py-2">
      <p className="text-sm text-ink">{t("workflows.companyNotice")}</p>
      {canCopy ? (
        <>
          <Button variant="secondary" size="sm" onClick={() => setCopying(true)}>
            {t("workflows.copyToWorkspace")}
          </Button>
          <NewTemplateDialog
            open={copying}
            onOpenChange={setCopying}
            templates={list.data?.templates ?? [template]}
            fromTemplateId={template.id}
            initialName={template.name}
            onCreate={async (body) => {
              const created = await create(body);
              void navigate({
                to: "/settings/workspace/$id/workflows/$templateId",
                params: { id: view.workspaceId, templateId: created.id },
              });
            }}
          />
        </>
      ) : null}
    </div>
  );
}
