/**
 * One inbox entry (feature 006 FR-015–FR-017, contracts/ui-contract.md "Inbox"): unread dot, who,
 * what, when, the comment's first line, and a "Show changes" disclosure for merged ones. The whole
 * entry is a link to the exact comment or change, and opening it marks it read.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "../../lib/format";
import {
  describeNotification,
  type InboxNotification,
  relativeTime,
  setReadOptimistically,
} from "../../lib/notifications";
import type { SentenceContext } from "../../lib/timeline";
import { CheckIcon, DotIcon } from "../icons";
import { UserAvatar } from "../UserAvatar";
import { buttonClass } from "../ui/button";

export function InboxEntry({
  notification: n,
  ctx,
  now,
  onResult,
}: {
  notification: InboxNotification;
  ctx: SentenceContext;
  now: number;
  /** The outcome of a read-state change: an error sentence, or null when it was saved. */
  onResult: (error: string | null, read: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const unread = n.readAt === null;
  const text = describeNotification(n, ctx);
  // The earliest change, at its timeline entry (a mention added by an edit opens the comment).
  const target = n.events[0]?.target;
  const actor = ctx.people[n.actorIds[0] ?? ""];
  const deleted = n.events.some((e) => e.commentDeleted) && n.excerpt === null;
  const exact = formatDateTime(n.lastEventAt);

  const setRead = (read: boolean) =>
    setReadOptimistically(queryClient, n, read).then(
      () => onResult(null, read),
      () => onResult(t("notifications.saveFailed"), read),
    );

  return (
    <li
      className={`group relative flex items-start gap-3 rounded-lg px-3 py-2.5 focus-within:bg-hover hover:bg-hover ${unread ? "bg-accent-soft/40" : ""}`}
    >
      <span className="mt-2 w-2 shrink-0">
        {unread ? (
          <>
            <DotIcon size={8} className="fill-accent text-accent" />
            <span className="sr-only">{t("inbox.unreadDot")}</span>
          </>
        ) : null}
      </span>
      <UserAvatar
        name={actor?.name ?? t("timeline.someone")}
        image={actor?.image ?? null}
        size={28}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to="/workspace/$id/t/$ref"
          params={{ id: n.workspace.id, ref: n.task.ref }}
          search={target ? { highlight: target.eventId, through: target.sequence } : {}}
          onClick={() => void setRead(true)}
          // Stretched over the whole entry; the buttons below sit above it.
          className={`text-sm text-ink no-underline after:absolute after:inset-0 after:rounded-lg hover:underline ${unread ? "font-semibold" : ""}`}
        >
          {text.summary}
          {text.via ? <span className="font-normal text-muted"> {text.via}</span> : null}
        </Link>
        {n.excerpt ? (
          <p className="truncate text-sm text-muted">{n.excerpt}</p>
        ) : deleted ? (
          <p className="text-sm text-muted italic">{t("notifications.commentDeleted")}</p>
        ) : null}
        <p className="text-xs text-muted">
          <time dateTime={new Date(n.lastEventAt).toISOString()}>
            {relativeTime(n.lastEventAt, now, i18n.language)}
          </time>
          {/* The exact time on hover or focus (spec Edge Cases "Clock in the inbox"). */}
          <span className="sr-only group-focus-within:not-sr-only group-hover:not-sr-only">
            {" · "}
            {exact}
          </span>
        </p>
        {text.details.length > 0 ? (
          <div className="relative z-10">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setOpen((o) => !o)}
              className="text-xs font-medium text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              {open
                ? t("inbox.hideChanges")
                : t("inbox.showChanges", { length: text.details.length })}
            </button>
            <ul
              id={detailsId}
              hidden={!open}
              className="mt-1 flex list-disc flex-col gap-0.5 pl-5 text-sm text-muted"
            >
              {text.details.map((d, i) => (
                <li key={`${n.events[i]?.changeEventId}-${n.events[i]?.reason}`}>{d}</li>
              ))}
              {n.moreEvents > 0 ? (
                <li>{t("inbox.moreChanges", { length: n.moreEvents })}</li>
              ) : null}
            </ul>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={unread ? t("inbox.markRead") : t("inbox.markUnread")}
        title={unread ? t("inbox.markRead") : t("inbox.markUnread")}
        onClick={() => void setRead(unread)}
        className={buttonClass("ghost", "sm", "relative z-10 shrink-0 px-1.5")}
      >
        {unread ? <CheckIcon /> : <DotIcon size={12} />}
      </button>
    </li>
  );
}
