import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MyTasksList } from "../../../../components/tasks/MyTasksList";
import { PageHeader } from "../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../components/ui/states";
import { myTasksQuery } from "../../../../lib/my-tasks";

/** My tasks (feature 006 User Story 5): open tasks assigned to me in this workspace. */
export const Route = createFileRoute("/_app/workspace/$id/my-tasks")({
  component: MyTasksPage,
});

function MyTasksPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const tasks = useQuery(myTasksQuery(id));

  let body: React.ReactNode;
  if (!tasks.data && tasks.isError) {
    body = (
      <ErrorState
        message={t("myTasks.loadFailed")}
        onRetry={() => tasks.refetch()}
        retrying={tasks.isFetching}
      />
    );
  } else if (!tasks.data) {
    body = <Skeleton rows={4} />;
  } else if (tasks.data.length === 0) {
    body = <EmptyState>{t("myTasks.empty")}</EmptyState>;
  } else {
    body = <MyTasksList workspaceId={id} items={tasks.data} />;
  }
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <PageHeader title={t("myTasks.title")} />
      {body}
    </div>
  );
}
