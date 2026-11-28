/**
 * The inbox body (feature 006 FR-014, contracts/ui-contract.md "Inbox"): notifications grouped by
 * task, groups ordered by their newest notification, "Load older" at the end.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { groupByTask, inboxQuery } from "../../lib/notifications";
import type { SentenceContext } from "../../lib/timeline";
import { Button } from "../ui/button";
import { EmptyState, ErrorState, Skeleton } from "../ui/states";
import { InboxEntry } from "./InboxEntry";

/** How often relative times ("5 min. ago") are refreshed on an open inbox. */
const CLOCK_TICK_MS = 60_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function InboxList({
  unreadOnly,
  headingId,
}: {
  unreadOnly: boolean;
  /** The page's heading, where focus goes when the focused entry leaves an "Unread only" list. */
  headingId: string;
}) {
  const { t, i18n } = useTranslation();
  const inbox = useInfiniteQuery(inboxQuery(unreadOnly));
  const [error, setError] = useState<string | null>(null);
  const pages = inbox.data?.pages;
  const items = useMemo(() => pages?.flatMap((p) => p.items) ?? [], [pages]);
  const groups = useMemo(() => groupByTask(items), [items]);
  const ctx: SentenceContext = useMemo(
    () => ({
      people: Object.assign({}, ...(pages ?? []).map((p) => p.people)),
      tasks: {},
      columns: Object.entries(Object.assign({}, ...(pages ?? []).map((p) => p.columns))).map(
        ([id, c]) => ({ id, name: (c as { name: string }).name }),
      ),
      t,
      language: i18n.language,
    }),
    [pages, t, i18n.language],
  );
  const multiple = pages?.[0]?.multipleWorkspaces ?? false;
  const now = useNow();
  const onResult = (failure: string | null, read: boolean) => {
    setError(failure);
    // Read in "Unread only": the entry leaves the list, so focus mustn't fall to the page body.
    if (!failure && read && unreadOnly) document.getElementById(headingId)?.focus();
  };

  if (!inbox.data && inbox.isError) {
    return (
      <ErrorState
        message={t("inbox.loadFailed")}
        onRetry={() => inbox.refetch()}
        retrying={inbox.isFetching}
      />
    );
  }
  if (!inbox.data) return <Skeleton rows={4} />;
  if (groups.length === 0) {
    return <EmptyState>{unreadOnly ? t("inbox.emptyUnread") : t("inbox.empty")}</EmptyState>;
  }
  return (
    <div className="flex flex-col gap-5">
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {groups.map((g) => (
        <section
          key={g.taskId}
          aria-labelledby={`inbox-${g.taskId}`}
          className="flex flex-col gap-1"
        >
          <h2
            id={`inbox-${g.taskId}`}
            className="flex min-w-0 flex-wrap items-baseline gap-x-2 px-3 text-sm"
          >
            <Link
              to="/workspace/$id/t/$ref"
              params={{ id: g.workspace.id, ref: g.task.ref }}
              className="min-w-0 truncate font-semibold text-ink no-underline hover:underline"
            >
              <span className="font-mono text-muted">{g.task.ref}</span> {g.task.title}
            </Link>
            <span className="text-xs text-muted">
              {multiple ? `${g.workspace.name} · ${g.project.name}` : g.project.name}
            </span>
          </h2>
          <ul className="flex flex-col">
            {g.items.map((n) => (
              <InboxEntry key={n.id} notification={n} ctx={ctx} now={now} onResult={onResult} />
            ))}
          </ul>
        </section>
      ))}
      {inbox.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            pending={inbox.isFetchingNextPage}
            onClick={() => void inbox.fetchNextPage()}
          >
            {t("inbox.loadOlder")}
          </Button>
        </div>
      ) : null}
      <p className="text-xs text-muted">{t("inbox.retention")}</p>
    </div>
  );
}
