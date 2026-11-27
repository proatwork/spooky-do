/**
 * The workspace home's project list (feature 003 FR-006, US4 1–2): active projects with their key
 * and open-task count, or the empty state with the next step for Members and Admins.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { projectsQuery } from "../../lib/projects";
import { Button } from "../ui/button";
import { SectionHeading } from "../ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../ui/states";
import { CreateProjectDialog } from "./CreateProjectDialog";

export function ProjectList({
  workspaceId,
  canCreate,
}: {
  workspaceId: string;
  canCreate: boolean;
}) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const projects = useQuery(projectsQuery(workspaceId));

  const create = canCreate ? (
    <Button onClick={() => setCreating(true)}>{t("projects.create")}</Button>
  ) : null;

  let body: React.ReactNode;
  if (projects.isError && !projects.data) {
    body = (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => projects.refetch()}
        retrying={projects.isFetching}
      />
    );
  } else if (!projects.data) {
    body = <Skeleton rows={3} />;
  } else if (projects.data.length === 0) {
    body = (
      <EmptyState title={t("projects.emptyTitle")} titleAs="h2">
        {canCreate ? t("projects.emptyBody") : null}
      </EmptyState>
    );
  } else {
    body = (
      <ul className="divide-y divide-line rounded-md border border-line bg-surface-raised">
        {projects.data.map((p) => (
          <li key={p.id}>
            <Link
              to="/workspace/$id/p/$key"
              params={{ id: workspaceId, key: p.key }}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-ink no-underline hover:bg-hover"
            >
              <span className="min-w-0 flex-1 font-medium break-words">{p.name}</span>
              <span className="rounded-sm border border-line-strong px-1.5 font-mono text-xs text-muted">
                {p.key}
              </span>
              <span className="text-sm text-muted">
                {t("projects.openTasks", { count: p.openTaskCount })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      {projects.data && projects.data.length === 0 ? null : (
        <SectionHeading action={create}>{t("projects.title")}</SectionHeading>
      )}
      {body}
      {projects.data && projects.data.length === 0 && create ? (
        <div className="-mt-2">{create}</div>
      ) : null}
      <Link
        to="/workspace/$id/projects/archived"
        params={{ id: workspaceId }}
        className="self-start text-sm text-accent underline"
      >
        {t("projects.archivedProjects")}
      </Link>
      {canCreate ? (
        <CreateProjectDialog workspaceId={workspaceId} open={creating} onOpenChange={setCreating} />
      ) : null}
    </section>
  );
}
