import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PublicError, PublicLayout, PublicStatusGroup } from "../../../components/share/PublicView";
import { MarkdownView } from "../../../components/ui/inline-markdown";
import { EmptyState, Skeleton } from "../../../components/ui/states";
import { publicViewQuery } from "../../../lib/share";

/**
 * /share/$token: a shared project for anyone with its link (feature 014 User Story 3 scenario 4).
 * Outside the app shell and public (`PUBLIC_PATHS`), so nobody is sent to sign in.
 */
export const Route = createFileRoute("/share/$token/")({
  component: SharedProjectPage,
});

function SharedProjectPage() {
  const { t } = useTranslation();
  const { token } = Route.useParams();
  const view = useQuery(publicViewQuery(token));

  if (!view.data) {
    return (
      <PublicLayout>
        {view.isError ? (
          <PublicError
            error={view.error}
            onRetry={() => view.refetch()}
            retrying={view.isFetching}
          />
        ) : (
          <Skeleton rows={4} />
        )}
      </PublicLayout>
    );
  }
  const { appName, project, columns } = view.data;
  const empty = columns.every((c) => c.taskCount === 0);
  return (
    <PublicLayout appName={appName}>
      <div className="flex flex-col gap-2">
        <p className="font-mono text-sm text-muted">{project.key}</p>
        <h1 className="text-2xl font-semibold break-words text-ink">{project.name}</h1>
        {project.description ? <MarkdownView source={project.description} /> : null}
      </div>
      {empty ? (
        <EmptyState>{t("share.empty")}</EmptyState>
      ) : (
        columns
          .filter((c) => c.taskCount > 0)
          .map((column) => <PublicStatusGroup key={column.id} token={token} column={column} />)
      )}
    </PublicLayout>
  );
}
