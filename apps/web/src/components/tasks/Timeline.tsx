/**
 * A task's Activity section (feature 004 User Stories 1–3; contracts/ui-contract.md): one timeline
 * of comments and recorded changes, oldest at the top with the latest loaded first, a "Comments
 * only" filter remembered in this browser, and the composer above it (feature 005), or the notice
 * that says why there's none.
 */
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  createCommentOptimistically,
  deleteCommentOptimistically,
  editCommentOptimistically,
} from "../../lib/comments";
import { meQuery } from "../../lib/me";
import type { Column } from "../../lib/projects";
import {
  mergedMaps,
  type SentenceContext,
  type TimelineFilter,
  timelineQuery,
  useTimelineFilter,
} from "../../lib/timeline";
import { membersQuery } from "../../lib/workspaces";
import { Button } from "../ui/button";
import type { MentionContext } from "../ui/inline-markdown";
import type { Mentionable } from "../ui/mention-textarea";
import { SegmentedControl } from "../ui/segmented-control";
import { ErrorState, Skeleton } from "../ui/states";
import { CommentComposer } from "./CommentComposer";
import { TimelineEntry } from "./TimelineEntry";

/** Why the composer isn't shown, if it isn't (spec Communication "Read-only thread", "Viewer"). */
export type ClosedReason = "viewer" | "task" | "project" | "workspace" | null;

export function Timeline({
  workspaceId,
  projectKey,
  taskRef,
  columns,
  closed,
  isAdmin,
  headingLevel = 2,
}: {
  workspaceId: string;
  projectKey: string;
  taskRef: string;
  columns: readonly Column[];
  closed: ClosedReason;
  isAdmin: boolean;
  /** One level below the task's title: 2 on the full page, 3 in the drawer. */
  headingLevel?: 2 | 3;
}) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const queryClient = useQueryClient();
  const [filter, setFilter] = useTimelineFilter();
  const timeline = useInfiniteQuery(timelineQuery(workspaceId, taskRef, filter));
  const { data: me } = useQuery(meQuery);
  const canComment = closed === null;
  const members = useQuery({ ...membersQuery(workspaceId), enabled: canComment });
  const place = { workspaceId, projectKey, ref: taskRef };

  const maps = useMemo(() => mergedMaps(timeline.data?.pages), [timeline.data]);
  const ctx: SentenceContext = {
    ...maps,
    columns,
    t,
    language: i18n.language,
  };
  const mentions: MentionContext = useMemo(
    () => ({ workspaceId, people: maps.people, formerMember: t("tasks.noLongerInWorkspace") }),
    [workspaceId, maps.people, t],
  );
  const people: Mentionable[] = (members.data ?? []).map((m) => ({
    userId: m.userId,
    name: m.name,
    image: m.image,
  }));
  // Newest first from the API; shown oldest first, earlier pages on request (research R9).
  const entries = (timeline.data?.pages.flatMap((p) => p.items) ?? []).slice().reverse();
  const hasComments = entries.some((e) => e.kind === "comment");

  // An archived project already says so in the banner at the top of the task page, so the
  // thread doesn't repeat the same sentence; the other reasons aren't shown anywhere else.
  const notice: Record<Exclude<ClosedReason, null>, string | null> = {
    viewer: t("comments.viewer"),
    task: t("comments.taskArchived"),
    project: null,
    workspace: t("workspace.archived"),
  };

  let body: React.ReactNode;
  // Only before the first answer: a refetch keeps what's shown, and the composer below with it.
  if (!timeline.data && timeline.isError) {
    body = (
      <ErrorState
        message={t("timeline.loadFailed")}
        onRetry={() => timeline.refetch()}
        retrying={timeline.isFetching}
      />
    );
  } else if (!timeline.data) {
    body = <Skeleton rows={2} />;
  } else {
    body = (
      <>
        {timeline.hasNextPage ? (
          <div>
            <Button
              variant="secondary"
              size="sm"
              pending={timeline.isFetchingNextPage}
              onClick={() => void timeline.fetchNextPage()}
            >
              {t("timeline.earlier")}
            </Button>
          </div>
        ) : null}
        {entries.length > 0 ? (
          <ul aria-label={t("timeline.title")} className="flex flex-col">
            {entries.map((entry) => (
              <TimelineEntry
                key={entry.id}
                entry={entry}
                ctx={ctx}
                mentions={mentions}
                people={people}
                permissions={{ me: me?.user.id ?? "", canComment, isAdmin }}
                onEdit={async (commentId, text) => {
                  await editCommentOptimistically(queryClient, place, commentId, text);
                }}
                onDelete={(commentId) =>
                  deleteCommentOptimistically(queryClient, place, commentId, me?.user.id ?? "")
                }
              />
            ))}
          </ul>
        ) : null}
        {!hasComments && !timeline.hasNextPage ? (
          <p className="text-sm text-muted">
            {canComment ? t("comments.emptyMember") : t("comments.emptyViewer")}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <Heading id={headingId} className="text-base font-semibold text-ink">
        {t("timeline.title")}
      </Heading>
      {/* Kaneo's order: the comment box above the timeline (feature 005 FR-002). */}
      {closed !== null ? (
        notice[closed] ? (
          <p className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink">
            {notice[closed]}
          </p>
        ) : null
      ) : me ? (
        <CommentComposer
          people={people}
          onSubmit={async (text) => {
            await createCommentOptimistically(queryClient, place, me.user, text);
          }}
        />
      ) : null}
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
