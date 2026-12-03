import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { BackIcon } from "../../../../../components/icons";
import { ErrorState, Skeleton } from "../../../../../components/ui/states";
import { TemplateEditor } from "../../../../../components/workflows/TemplateEditor";
import { ApiError } from "../../../../../lib/api";
import { templateQuery, type WorkflowView } from "../../../../../lib/workflows";

/** A company template in Admin, edited with the workspaces' editor (spec US5 #1, FR-009). */
export const Route = createFileRoute("/_app/settings/deployment/workflows/$templateId")({
  component: AdminTemplatePage,
});

const COMPANY: WorkflowView = { kind: "company" };

function AdminTemplatePage() {
  const { t } = useTranslation();
  const { templateId } = Route.useParams();
  const navigate = useNavigate();
  const query = useQuery(templateQuery(COMPANY, templateId));
  const template = query.data;

  const back = (
    <Link
      to="/settings/deployment/workflows"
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
  return (
    <div className="flex flex-col gap-4">
      {back}
      <TemplateEditor
        key={template.id}
        view={COMPANY}
        template={template}
        editable
        headingLevel={1}
        onDeleted={() => void navigate({ to: "/settings/deployment/workflows" })}
      />
    </div>
  );
}
