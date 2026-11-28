/**
 * One inbox entry (feature 006 FR-015–FR-017, contracts/ui-contract.md "Inbox"): unread dot, who,
 * what, when, the comment's first line, and a "Show changes" disclosure for merged ones. The
 * entry links to the exact comment or change and marks itself read on the way.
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
  onError,
}: {
  notification: InboxNotification;
  ctx: SentenceContext;
  now: number;
  onError: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const unread = n.readAt === null;
  const text = describeNotification(n, ctx);
  const target = n.events[0];
  const actor = ctx.people[n.actorIds[0] ?? ""];
  const deleted = n.events.some((e) => e.commentDeleted) && n.excerpt === null;

  const setRead = (read: boolean) =>
    setReadOptimistically(queryClient, n, read).catch(() => onError(t("notifications.saveFailed")));

  return (
    <li
      className={`flex items-start gap-3 rounded-lg px-3 py-2.5 ${unread ? "bg-accent-soft/40" : ""}`}
    >
      <span className="mt-2 w-2 shrink-0" aria-hidden={!unread}>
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
          search={target ? { highlight: target.changeEventId, through: target.sequence } : {}}
          onClick={() => void setRead(true)}
          className={`text-sm text-ink no-underline hover:underline ${unread ? "font-semibold" : ""}`}
        >
          {text.summary}
          {text.via ? <span className="font-normal text-muted"> {text.via}</span> : null}
        </Link>
        {n.excerpt ? (
          <p className="truncate text-sm text-muted">{n.excerpt}</p>
        ) : deleted ? (
          <p className="text-sm text-muted italic">{t("notifications.commentDeleted")}</p>
        ) : null}
        <time
          dateTime={new Date(n.lastEventAt).toISOString()}
          title={formatDateTime(n.lastEventAt)}
          className="text-xs text-muted"
        >
          {relativeTime(n.lastEventAt, now, i18n.language)}
        </time>
        {text.details.length > 0 ? (
          <div>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setOpen((o) => !o)}
              className="text-xs font-medium text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              {open ? t("inbox.hideChanges") : t("inbox.showChanges", { length: n.eventCount })}
            </button>
            <ul
              id={detailsId}
              hidden={!open}
              className="mt-1 flex list-disc flex-col gap-0.5 pl-5 text-sm text-muted"
            >
              {text.details.map((d, i) => (
                <li key={`${n.events[i]?.changeEventId}-${n.events[i]?.reason}`}>{d}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={unread ? t("inbox.markRead") : t("inbox.markUnread")}
        title={unread ? t("inbox.markRead") : t("inbox.markUnread")}
        onClick={() => void setRead(unread)}
        className={buttonClass("ghost", "sm", "shrink-0 px-1.5")}
      >
        {unread ? <CheckIcon /> : <DotIcon size={12} />}
      </button>
    </li>
  );
}
