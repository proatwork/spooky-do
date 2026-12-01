import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PublicError, PublicLayout, PublicTaskView } from "../../../../components/share/PublicView";
import { Skeleton } from "../../../../components/ui/states";
import { publicTaskQuery, publicViewQuery } from "../../../../lib/share";

/**
 * /share/$token/t/$ref: one task of a shared project (feature 014 User Story 3 scenario 5), with
 * its description and subtasks. A task outside the project, or archived, isn't found.
 */
export const Route = createFileRoute("/share/$token/t/$ref")({
  component: SharedTaskPage,
});

function SharedTaskPage() {
  const { t } = useTranslation();
  const { token, ref } = Route.useParams();
  const view = useQuery(publicViewQuery(token));
  const task = useQuery(publicTaskQuery(token, ref));
  const failed = view.error ?? task.error;

  let body: React.ReactNode;
  if (failed && (!view.data || !task.data)) {
    body = (
      <PublicError
        error={failed}
        onRetry={() => {
          void view.refetch();
          void task.refetch();
        }}
        retrying={view.isFetching || task.isFetching}
      />
    );
  } else if (!view.data || !task.data) {
    body = <Skeleton rows={5} />;
  } else {
    body = (
      <PublicTaskView
        token={token}
        task={task.data}
        statusName={view.data.columns.find((c) => c.id === task.data.columnId)?.name}
      />
    );
  }
  return (
    <PublicLayout appName={view.data?.appName}>
      {view.data ? (
        <Link
          to="/share/$token"
          params={{ token }}
          className="self-start text-sm text-muted hover:text-ink hover:underline"
        >
          {t("share.allTasks")} · {view.data.project.name}
        </Link>
      ) : null}
      {body}
    </PublicLayout>
  );
}
