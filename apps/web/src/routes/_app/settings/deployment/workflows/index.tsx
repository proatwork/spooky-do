import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../../components/ui/button";
import { ErrorText } from "../../../../../components/ui/field";
import { PageHeader } from "../../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../../components/ui/states";
import { NewTemplateDialog } from "../../../../../components/workflows/NewTemplateDialog";
import { TemplateCard } from "../../../../../components/workflows/TemplateCard";
import { ApiError } from "../../../../../lib/api";
import {
  setCompanyDefault,
  type Template,
  templatesQuery,
  useCreateTemplate,
  type WorkflowView,
  workflowKeys,
} from "../../../../../lib/workflows";

/**
 * Admin → Workflows (feature 009 User Story 5; contracts/ui-contract.md "Admin → Workflows"): the
 * company templates, the default first, with "New template" and "Make company default".
 */
export const Route = createFileRoute("/_app/settings/deployment/workflows/")({
  component: AdminWorkflowsPage,
});

const COMPANY: WorkflowView = { kind: "company" };

/** The company default leads the list (spec US5 #1: "Starter first, marked as default"). */
function defaultFirst(templates: readonly Template[]): Template[] {
  return [...templates].sort((a, b) => Number(b.isCompanyDefault) - Number(a.isCompanyDefault));
}

function AdminWorkflowsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useQuery(templatesQuery(COMPANY));
  const create = useCreateTemplate(COMPANY);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = list.data;
  const defaultId = data?.templates.find((x) => x.isCompanyDefault)?.id;

  async function makeDefault(template: Template) {
    setError(null);
    try {
      await setCompanyDefault(template.id);
      // Workspaces that follow the company default see it change too.
      await queryClient.invalidateQueries({ queryKey: workflowKeys.all });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={t("workflows.title")}
        description={t("workflows.intro")}
        action={
          data ? (
            <Button onClick={() => setCreating(true)}>{t("workflows.newTemplate")}</Button>
          ) : null
        }
      />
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
          {error ? <ErrorText>{error}</ErrorText> : null}
          {data.templates.length === 0 ? (
            <EmptyState>{t("workflows.empty")}</EmptyState>
          ) : (
            <ul aria-label={t("workflows.templatesLabel")} className="flex flex-col gap-3">
              {defaultFirst(data.templates).map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  headingLevel={2}
                  isDefault={template.isCompanyDefault}
                  name={
                    <Link
                      to="/settings/deployment/workflows/$templateId"
                      params={{ templateId: template.id }}
                      className="underline-offset-2 hover:underline"
                    >
                      {template.name}
                    </Link>
                  }
                  actions={
                    template.isCompanyDefault ? null : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void makeDefault(template)}
                      >
                        {t("workflows.makeCompanyDefault")}
                      </Button>
                    )
                  }
                />
              ))}
            </ul>
          )}
          <NewTemplateDialog
            open={creating}
            onOpenChange={setCreating}
            templates={data.templates}
            fromTemplateId={defaultId ?? data.templates[0]?.id ?? ""}
            onCreate={async (body) => {
              const template = await create(body);
              void navigate({
                to: "/settings/deployment/workflows/$templateId",
                params: { templateId: template.id },
              });
            }}
          />
        </>
      )}
    </div>
  );
}
