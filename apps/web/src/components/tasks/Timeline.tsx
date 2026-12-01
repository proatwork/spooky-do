/**
 * A task's Activity section (feature 004 User Stories 1–3; contracts/ui-contract.md): one timeline
 * of comments and recorded changes, oldest at the top with the latest loaded first, a "Comments
 * only" filter remembered in this browser, and the composer above it (feature 005), or the notice
 * that says why there's none.
 */

import { HIGHLIGHT_MS } from "@ppm/shared";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  createCommentOptimistically,
  createReply,
  deleteCommentOptimistically,
  editCommentOptimistically,
  reactToComment,
  resolveThread,
} from "../../lib/comments";
import { taskLink } from "../../lib/links";
import { meQuery } from "../../lib/me";
import type { Column } from "../../lib/projects";
import {
  historyColumns,
  mergedMaps,
  type SentenceContext,
  type TimelineFilter,
  timelineQuery,
  useTimelineFilter,
} from "../../lib/timeline";
import { membersQuery, peopleOf } from "../../lib/workspaces";
import { Button } from "../ui/button";
import type { MentionContext } from "../ui/inline-markdown";
import type { Mentionable } from "../ui/mention-textarea";
import { SegmentedControl } from "../ui/segmented-control";
import { ErrorState, Skeleton } from "../ui/states";
import { CommentComposer } from "./CommentComposer";
import { entryDomId, TimelineEntry } from "./TimelineEntry";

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
  highlight,
  through,
  onHighlightShown,
}: {
  workspaceId: string;
  projectKey: string;
  taskRef: string;
  columns: readonly Column[];
  closed: ClosedReason;
  isAdmin: boolean;
  /** One level below the task's title: 2 on the full page, 3 in the drawer. */
  headingLevel?: 2 | 3;
  /** Feature 006 research R7: the entry a notification links to. */
  highlight?: { eventId: string };
  /**
   * Its sequence: the first page reaches down to it. Kept after the highlight is shown, so the
   * loaded list doesn't change under the person.
   */
  through?: number;
  /** Called once the highlight has been shown, so the address can drop it. */
  onHighlightShown?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const queryClient = useQueryClient();
  const [rememberedFilter, setRememberedFilter] = useTimelineFilter();
  // A deep-linked change must be on screen, so a linked load shows everything until the person
  // picks a filter themselves.
  const [pinnedAll, setPinnedAll] = useState(through !== undefined || highlight !== undefined);
  const filter = pinnedAll ? "all" : rememberedFilter;
  const setFilter = (next: TimelineFilter) => {
    setPinnedAll(false);
    setRememberedFilter(next);
  };
  const timeline = useInfiniteQuery(timelineQuery(workspaceId, taskRef, filter, through));
  const { data: me } = useQuery(meQuery);
  const canComment = closed === null;
  const members = useQuery({ ...membersQuery(workspaceId), enabled: canComment });
  const place = { workspaceId, projectKey, ref: taskRef };

  const maps = useMemo(() => mergedMaps(timeline.data?.pages), [timeline.data]);
  const ctx: SentenceContext = {
    people: maps.people,
    tasks: maps.tasks,
    columns: historyColumns(columns, maps.columnNames),
    t,
    language: i18n.language,
  };
  const mentions: MentionContext = useMemo(
    () => ({ workspaceId, people: maps.people, formerMember: t("tasks.noLongerInWorkspace") }),
    [workspaceId, maps.people, t],
  );
  const people: Mentionable[] = peopleOf(members.data).map((m) => ({
    userId: m.userId,
    name: m.name,
    image: m.image,
  }));
  // Newest first from the API; shown oldest first, earlier pages on request (research R9).
  const entries = (timeline.data?.pages.flatMap((p) => p.items) ?? []).slice().reverse();
  const hasComments = entries.some((e) => e.kind === "comment");
  const highlighted = useHighlight(
    highlight?.eventId,
    // A reply's link highlights the reply inside its thread (feature 008 research R6).
    entries.some(
      (e) => e.id === highlight?.eventId || e.replies?.some((r) => r.id === highlight?.eventId),
    ),
    onHighlightShown,
  );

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
                highlightedId={highlighted}
                commentLink={(e) => taskLink(workspaceId, taskRef, e)}
                uploadsTo={{ workspaceId, taskRef }}
                onReply={async (parentId, text, attachmentIds) => {
                  await createReply(queryClient, place, parentId, text, attachmentIds);
                }}
                onReact={(commentId, emoji, on) =>
                  reactToComment(queryClient, place, commentId, emoji, on)
                }
                onResolve={(commentId, on) => resolveThread(queryClient, place, commentId, on)}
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
          uploadsTo={{ workspaceId, taskRef }}
          onSubmit={async (text, attachmentIds) => {
            await createCommentOptimistically(queryClient, place, me.user, text, attachmentIds);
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

/**
 * Scrolls a deep-linked entry into view once it has loaded and marks it for `HIGHLIGHT_MS`
 * (contracts/ui-contract.md "Task drawer and full page"). Returns the entry marked right now.
 */
function useHighlight(
  eventId: string | undefined,
  loaded: boolean,
  onShown: (() => void) | undefined,
): string | undefined {
  const [marked, setMarked] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!eventId || !loaded) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    document
      .getElementById(entryDomId(eventId))
      ?.scrollIntoView?.({ block: "center", behavior: reduced ? "auto" : "smooth" });
    setMarked(eventId);
    const timer = window.setTimeout(() => {
      setMarked(undefined);
      onShown?.();
    }, HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [eventId, loaded, onShown]);
  return marked;
}
