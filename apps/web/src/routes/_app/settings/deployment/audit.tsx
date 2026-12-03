import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AuditLog } from "../../../../components/AuditLog";
import { PageHeader } from "../../../../components/ui/page-header";

/** /settings/deployment/audit: every admin action across the deployment (spec User Story 8, FR-024). */
export const Route = createFileRoute("/_app/settings/deployment/audit")({
  component: AdminAuditPage,
});

function AdminAuditPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("audit.title")} />
      <AuditLog />
    </div>
  );
}
