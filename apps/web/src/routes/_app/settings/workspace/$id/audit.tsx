import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AuditLog } from "../../../../../components/AuditLog";
import { SectionHeading } from "../../../../../components/ui/page-header";
import { ErrorState } from "../../../../../components/ui/states";
import { useWorkspace } from "../../../../../lib/me";

/**
 * A workspace's audit log, for its admins and deployment admins only (FR-024). Anyone else gets
 * the same "not found" as a bad id.
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/audit")({
  component: WorkspaceAuditPage,
});

function WorkspaceAuditPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { workspace } = useWorkspace(id);
  if (!workspace) return null;
  if (workspace.role !== "admin") return <ErrorState message={t("common.notFound")} />;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading>{t("audit.title")}</SectionHeading>
      <AuditLog workspaceId={id} />
    </section>
  );
}
