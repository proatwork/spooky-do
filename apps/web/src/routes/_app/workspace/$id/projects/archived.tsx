import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { SectionHeading } from "../../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../../components/ui/states";
import { projectsQuery } from "../../../../../lib/projects";

/** The workspace's archived projects (feature 003 FR-005): readable, restorable by admins. */
export const Route = createFileRoute("/_app/workspace/$id/projects/archived")({
  component: ArchivedProjects,
});

function ArchivedProjects() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const projects = useQuery(projectsQuery(id, true));
  return (
    <section className="flex flex-col gap-4">
      <SectionHeading>{t("projects.archivedProjects")}</SectionHeading>
      {projects.isError && !projects.data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => projects.refetch()}
          retrying={projects.isFetching}
        />
      ) : !projects.data ? (
        <Skeleton rows={2} />
      ) : projects.data.length === 0 ? (
        <EmptyState>{t("projects.noArchivedProjects")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line bg-surface-raised">
          {projects.data.map((p) => (
            <li key={p.id}>
              <Link
                to="/workspace/$id/p/$key"
                params={{ id, key: p.key }}
                className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3 text-ink no-underline hover:bg-hover"
              >
                <span className="min-w-0 flex-1 font-medium break-words">{p.name}</span>
                <span className="rounded-sm border border-line-strong px-1.5 font-mono text-xs text-muted">
                  {p.key}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
