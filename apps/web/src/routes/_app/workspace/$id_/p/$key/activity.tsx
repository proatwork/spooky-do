import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { EntryTime } from "../../../../../../components/tasks/TimelineEntry";
import { UserAvatar } from "../../../../../../components/UserAvatar";
import { Button } from "../../../../../../components/ui/button";
import { SegmentedControl } from "../../../../../../components/ui/segmented-control";
import { EmptyState, ErrorState, Skeleton } from "../../../../../../components/ui/states";
import { projectQuery } from "../../../../../../lib/projects";
import { TaskDrawerLink } from "../../../../../../lib/task-drawer";
import {
  activityQuery,
  excerptText,
  historyColumns,
  mergedMaps,
  type SentenceContext,
  sentencesFor,
  type TimelineFilter,
  useTimelineFilter,
  viaFor,
} from "../../../../../../lib/timeline";

/**
 * A project's Activity view (feature 004 User Story 4; contracts/ui-contract.md "Project Activity
 * view"): changes and comments across its tasks, newest first, each naming its task as a link.
 */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/activity")({
  component: ActivityPage,
});

const AVATAR_PX = 24;

function ActivityPage() {
  const { t, i18n } = useTranslation();
  const { id, key } = Route.useParams();
  const [filter, setFilter] = useTimelineFilter();
  const project = useQuery(projectQuery(id, key));
  const activity = useInfiniteQuery(activityQuery(id, key, filter));
  const maps = useMemo(() => mergedMaps(activity.data?.pages), [activity.data]);
  const ctx: SentenceContext = {
    people: maps.people,
    tasks: maps.tasks,
    columns: historyColumns(project.data?.columns ?? [], maps.columnNames),
    t,
    language: i18n.language,
  };
  const items = activity.data?.pages.flatMap((p) => p.items) ?? [];

  let body: React.ReactNode;
  if (!activity.data && activity.isError) {
    body = (
      <ErrorState
        message={t("timeline.loadFailed")}
        onRetry={() => activity.refetch()}
        retrying={activity.isFetching}
      />
    );
  } else if (!activity.data) {
    body = <Skeleton rows={4} />;
  } else if (items.length === 0) {
    body = <EmptyState>{t("activity.empty")}</EmptyState>;
  } else {
    body = (
      <>
        <ul
          aria-label={t("activity.label")}
          className="divide-y divide-line rounded-lg border border-line bg-surface-raised"
        >
          {items.map((entry) => {
            const actor = maps.people[entry.actorId];
            const actorName = actor?.name ?? t("timeline.someone");
            const via = viaFor(entry, t);
            return (
              <li key={entry.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
                <UserAvatar name={actorName} image={actor?.image ?? null} size={AVATAR_PX} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {entry.task ? (
                    <TaskDrawerLink
                      taskRef={entry.task.ref}
                      className="min-w-0 text-sm font-medium break-words text-ink underline-offset-2 hover:underline"
                    >
                      <span className="mr-1.5 font-mono text-xs text-muted">{entry.task.ref}</span>{" "}
                      {entry.task.title}
                    </TaskDrawerLink>
                  ) : null}
                  {sentencesFor(entry, ctx).map((sentence) => (
                    <p key={sentence} className="text-sm break-words text-ink">
                      {sentence}
                      {via ? <span className="text-muted"> {via}</span> : null}
                    </p>
                  ))}
                  {entry.excerpt ? (
                    <p className="text-sm break-words whitespace-pre-line text-muted">
                      {excerptText(entry.excerpt, maps.people)}
                    </p>
                  ) : null}
                  <EntryTime at={entry.at} />
                </div>
              </li>
            );
          })}
        </ul>
        {activity.hasNextPage ? (
          <div>
            <Button
              variant="secondary"
              pending={activity.isFetchingNextPage}
              onClick={() => void activity.fetchNextPage()}
            >
              {t("activity.older")}
            </Button>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <section aria-label={t("activity.view")} className="flex min-w-0 flex-col gap-4">
      <SegmentedControl<TimelineFilter>
        label={t("timeline.filterLabel")}
        value={filter}
        onValueChange={setFilter}
        options={[
          { value: "all", label: t("timeline.all") },
          { value: "comments", label: t("timeline.commentsOnly") },
        ]}
      />
      {body}
    </section>
  );
}
