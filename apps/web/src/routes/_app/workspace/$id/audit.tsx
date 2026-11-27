import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AuditLog } from "../../../../components/AuditLog";
import { useWorkspace } from "../../../../lib/me";

/**
 * A workspace's audit log, for its admins and deployment admins only (FR-024). Anyone else gets
 * the same "not found" as a bad id.
 */
export const Route = createFileRoute("/_app/workspace/$id/audit")({
  component: WorkspaceAuditPage,
});

function WorkspaceAuditPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { workspace } = useWorkspace(id);
  if (!workspace) return null;
  if (workspace.role !== "admin") return <p role="alert">{t("common.notFound")}</p>;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("audit.title")}</h2>
      <AuditLog workspaceId={id} />
    </section>
  );
}
