/**
 * A workspace's page frame (feature 016 research R2), shared by its daily pages
 * (`/workspace/{id}/…`) and its Settings pages (`/settings/workspace/{id}/…`). Someone who can't
 * see the workspace gets the same "not found" as a bad id (feature 001 FR-016). The workspace's
 * name is each page's one `h1` (feature 002 FR-009).
 */
import { Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useWorkspace } from "../../lib/me";
import { ArchivedBanner } from "../ArchivedBanner";
import { PageHeader } from "../ui/page-header";
import { ErrorState, Skeleton } from "../ui/states";

export function WorkspaceLayout({ id }: { id: string }) {
  const { t } = useTranslation();
  const { workspace, pending, isError, refetch, isFetching } = useWorkspace(id);

  if (isError && !workspace) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => refetch()}
        retrying={isFetching}
      />
    );
  }
  if (pending) return <Skeleton rows={3} />;
  if (!workspace) return <ErrorState message={t("common.notFound")} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={workspace.name}>
        {workspace.archived ? <ArchivedBanner /> : null}
      </PageHeader>
      <Outlet />
    </div>
  );
}
