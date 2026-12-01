/**
 * One entry of a timeline (feature 004 contracts/ui-contract.md "Task page: Activity section"):
 * a recorded change as a sentence, or a comment with its author, time, "edited" mark and text,
 * or the "Comment deleted" placeholder. The author edits in place; the author or an admin deletes
 * after a confirmation.
 */
import { commentBodyProblem } from "@ppm/shared";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { useCopy } from "../../lib/clipboard";
import { isPending } from "../../lib/comments";
import { formatDateTime } from "../../lib/format";
import {
  type TimelineEntry as Entry,
  type SentenceContext,
  sentencesFor,
  viaFor,
} from "../../lib/timeline";
import { MoreIcon } from "../icons";
import { UserAvatar } from "../UserAvatar";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { ErrorText } from "../ui/field";
import { MarkdownView, type MentionContext } from "../ui/inline-markdown";
import { type Mentionable, MentionTextarea } from "../ui/mention-textarea";
import { Menu, MenuItem } from "../ui/menu";

const AVATAR_PX = 24;

/** A time whose text is the full date and time (contracts/ui-contract.md). */
export function EntryTime({ at }: { at: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} className="text-xs text-muted">
      {formatDateTime(at)}
    </time>
  );
}

export interface EntryPermissions {
  /** The signed-in person's ID. */
  me: string;
  /** May write comments here: a Member or Admin on a live task. */
  canComment: boolean;
  /** A workspace or deployment admin, who may delete anyone's comment (FR-004). */
  isAdmin: boolean;
}

/** A deep-linked entry (feature 006 research R7): an outline and tint, not colour alone. */
const HIGHLIGHT = "rounded-md bg-accent-soft outline-2 outline-offset-2 outline-accent";

export function TimelineEntry({
  entry,
  ctx,
  mentions,
  permissions,
  people,
  onEdit,
  onDelete,
  highlighted = false,
  commentLink,
}: {
  entry: Entry;
  /** Opened from a notification: scrolled to and marked for a moment. */
  highlighted?: boolean;
  /** A comment's stable link (feature 014 FR-004), for its "Copy link". */
  commentLink: (entry: Entry) => string;
  ctx: SentenceContext;
  mentions: MentionContext;
  permissions: EntryPermissions;
  /** Who the edit box suggests after "@". */
  people: readonly Mentionable[];
  onEdit: (commentId: string, body: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const actor = ctx.people[entry.actorId];
  const actorName = actor?.name ?? t("timeline.someone");
  const via = viaFor(entry, t);

  if (entry.kind !== "comment" || !entry.comment) {
    return (
      <li
        id={entryDomId(entry.id)}
        className={`flex items-start gap-3 py-2 ${highlighted ? HIGHLIGHT : ""}`}
      >
        <UserAvatar name={actorName} image={actor?.image ?? null} size={AVATAR_PX} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {sentencesFor(entry, ctx).map((sentence) => (
            <p key={sentence} className="text-sm break-words text-ink">
              {sentence}
              {via ? <span className="text-muted"> {via}</span> : null}
            </p>
          ))}
          <EntryTime at={entry.at} />
        </div>
      </li>
    );
  }
  return (
    <CommentEntry
      entry={entry}
      comment={entry.comment}
      authorName={actorName}
      authorImage={actor?.image ?? null}
      inWorkspace={actor?.inWorkspace ?? true}
      via={via}
      mentions={mentions}
      permissions={permissions}
      people={people}
      onEdit={onEdit}
      onDelete={onDelete}
      highlighted={highlighted}
      link={commentLink(entry)}
    />
  );
}

/** The DOM id of a timeline entry, for scrolling a deep-linked one into view. */
export const entryDomId = (id: string) => `timeline-entry-${id}`;

function CommentEntry({
  highlighted,
  entry,
  comment,
  authorName,
  authorImage,
  inWorkspace,
  via,
  mentions,
  permissions,
  people,
  onEdit,
  onDelete,
  link,
}: {
  highlighted: boolean;
  link: string;
  entry: Entry;
  comment: NonNullable<Entry["comment"]>;
  authorName: string;
  authorImage: string | null;
  inWorkspace: boolean;
  via: string | null;
  mentions: MentionContext;
  permissions: EntryPermissions;
  people: readonly Mentionable[];
  onEdit: (commentId: string, body: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const pending = isPending(entry);
  const { copy, status } = useCopy();
  const deleted = comment.deletedAt !== null;
  const mine = comment.authorId === permissions.me;
  const canEdit = permissions.canComment && mine && !deleted && !pending;
  const canDelete = permissions.canComment && (mine || permissions.isAdmin) && !deleted && !pending;

  function startEditing() {
    setDraft(comment.body ?? "");
    setError(null);
    setEditing(true);
  }

  async function save() {
    const problem = commentBodyProblem(draft);
    if (problem) {
      setError(
        problem.reason === "empty"
          ? t("comments.empty")
          : t("comments.tooLong", { length: problem.count }),
      );
      return;
    }
    if (draft.trim() === comment.body) {
      setEditing(false);
      return;
    }
    setError(null);
    try {
      await onEdit(comment.id, draft);
      setEditing(false);
    } catch (e) {
      // The box stays open with the text, so nothing typed is lost (spec Edge Cases).
      if (e instanceof ApiError && e.code === "COMMENT_DELETED")
        setError(t("comments.editDeleted"));
      else if (e instanceof ApiError && e.status < 500 && e.code !== "UNKNOWN") setError(e.message);
      else setError(t("comments.saveFailed"));
    }
  }

  const header = (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="text-sm font-semibold break-words text-ink">{authorName}</span>
      {!inWorkspace ? (
        <span className="text-xs text-muted">{t("tasks.noLongerInWorkspace")}</span>
      ) : null}
      <EntryTime at={comment.createdAt} />
      {comment.editedAt !== null && !deleted ? (
        <span
          className="text-xs text-muted"
          title={t("comments.editedAt", { date: formatDateTime(comment.editedAt) })}
        >
          {t("comments.edited")}
        </span>
      ) : null}
      {via ? <span className="text-xs text-muted">{via}</span> : null}
      {pending ? (
        <span role="status" className="text-xs text-muted">
          {t("comments.pending")}
        </span>
      ) : null}
    </div>
  );

  return (
    <li
      id={entryDomId(entry.id)}
      className={`flex items-start gap-3 py-2 ${highlighted ? HIGHLIGHT : ""}`}
    >
      <UserAvatar name={authorName} image={authorImage} size={AVATAR_PX} />
      <div className="min-w-0 flex-1 rounded-lg border border-line bg-surface-raised px-3 py-2">
        <div className="flex items-start justify-between gap-2">
          {header}
          {!pending && !editing ? (
            <div className="flex shrink-0 items-center gap-2">
              {status}
              <Menu
                label={t("comments.actions")}
                align="end"
                triggerClassName="-my-1 -mr-1.5 min-h-7 px-1"
                trigger={<MoreIcon />}
              >
                <MenuItem onClick={() => void copy(link, t("copy.linkCopied"))}>
                  {t("comments.copyLink")}
                </MenuItem>
                {canEdit ? <MenuItem onClick={startEditing}>{t("comments.edit")}</MenuItem> : null}
                {canDelete ? (
                  <MenuItem onClick={() => setConfirming(true)}>{t("comments.delete")}</MenuItem>
                ) : null}
              </Menu>
            </div>
          ) : null}
        </div>
        {editing ? (
          <div className="mt-2 flex flex-col gap-2">
            <label htmlFor={`${id}-edit`} className="sr-only">
              {t("comments.editLabel")}
            </label>
            <MentionTextarea
              id={`${id}-edit`}
              autoFocus
              rows={4}
              value={draft}
              people={people}
              onValueChange={setDraft}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  // Cancels the edit only; the task drawer around it stays open.
                  e.stopPropagation();
                  setEditing(false);
                }
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void save();
                }
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className="min-h-24"
            />
            {error ? (
              <div id={`${id}-error`}>
                <ErrorText>{error}</ErrorText>
              </div>
            ) : null}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void save()}>
                {t("comments.save")}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        ) : deleted ? (
          <p className="mt-1 text-sm text-muted italic">{t("comments.deleted")}</p>
        ) : (
          <div className="mt-1">
            <MarkdownView source={comment.body ?? ""} mentions={mentions} />
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("comments.deleteTitle")}
        message={t("comments.deleteConfirm")}
        confirmLabel={t("comments.delete")}
        danger
        onConfirm={async () => {
          try {
            await onDelete(comment.id);
          } catch (e) {
            throw new Error(
              e instanceof ApiError && e.status < 500 ? e.message : t("comments.deleteFailed"),
            );
          }
        }}
      />
    </li>
  );
}
