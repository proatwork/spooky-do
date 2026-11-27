import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ArchivedBanner } from "../../../../components/ArchivedBanner";
import { PageHeader } from "../../../../components/ui/page-header";
import { ErrorState, Skeleton } from "../../../../components/ui/states";
import { useWorkspace } from "../../../../lib/me";

/**
 * A workspace's pages. Someone who can't see it gets the same "not found" as a bad id (FR-016).
 * The workspace's name is each page's one `h1`; the pages themselves are in the sidebar
 * (feature 002 FR-003, FR-009).
 */
export const Route = createFileRoute("/_app/workspace/$id")({
  component: WorkspaceLayout,
});

function WorkspaceLayout() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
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
