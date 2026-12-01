/**
 * One entry of a timeline (feature 004 contracts/ui-contract.md "Task page: Activity section"):
 * a recorded change as a sentence, or a comment with its author, time, "edited" mark and text,
 * or the "Comment deleted" placeholder. The author edits in place; the author or an admin deletes
 * after a confirmation. A top-level comment heads its thread: its replies indented under it, oldest
 * first, and the reply box, which "Reply" and "Quote" open (feature 008 User Story 3).
 */
import { commentBodyProblem } from "@ppm/shared";
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { useCopy } from "../../lib/clipboard";
import { isPending, quoteMarkdown } from "../../lib/comments";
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
import { CommentComposer } from "./CommentComposer";
import { ReactionBar } from "./ReactionBar";
import { CommentFiles } from "./TaskFiles";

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

/** A reply as its thread holds it: an entry with no replies of its own. */
type Reply = NonNullable<Entry["replies"]>[number];

export function TimelineEntry({
  entry,
  ctx,
  mentions,
  permissions,
  people,
  onEdit,
  onDelete,
  onReply,
  onReact,
  onResolve,
  uploadsTo = null,
  highlightedId = null,
  commentLink,
}: {
  entry: Entry;
  /** Adds or removes the person's reaction (feature 008 FR-015). */
  onReact?: (commentId: string, emoji: string, on: boolean) => Promise<void>;
  /** Resolves or reopens a thread (feature 008 FR-016). */
  onResolve?: (commentId: string, on: boolean) => Promise<void>;
  /** Opened from a notification: this entry, or one of its replies, is scrolled to and marked. */
  highlightedId?: string | null;
  /** A comment's stable link (feature 014 FR-004), for its "Copy link". */
  commentLink: (entry: { id: string; sequence: number }) => string;
  ctx: SentenceContext;
  mentions: MentionContext;
  permissions: EntryPermissions;
  /** Who the edit box suggests after "@". */
  people: readonly Mentionable[];
  onEdit: (commentId: string, body: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  /** Posts a reply under the thread `parentId` heads; rejects when it wasn't saved. */
  onReply?: (parentId: string, body: string, attachmentIds: string[]) => Promise<void>;
  /** Where a reply's pasted files go. */
  uploadsTo?: { workspaceId: string; taskRef: string } | null;
}) {
  const { t } = useTranslation();
  const actor = ctx.people[entry.actorId];
  const actorName = actor?.name ?? t("timeline.someone");
  const via = viaFor(entry, t);
  const highlighted = entry.id === highlightedId;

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
    <CommentThread
      entry={entry}
      comment={entry.comment}
      ctx={ctx}
      mentions={mentions}
      permissions={permissions}
      people={people}
      onEdit={onEdit}
      onDelete={onDelete}
      onReply={onReply}
      onReact={onReact}
      onResolve={onResolve}
      uploadsTo={uploadsTo}
      highlightedId={highlightedId}
      commentLink={commentLink}
    />
  );
}

/**
 * A top-level comment, its replies and its reply box (feature 008 FR-013, FR-014). The box's text
 * lives here, so "Quote" adds to whatever is already being written.
 */
function CommentThread({
  entry,
  comment,
  ctx,
  mentions,
  permissions,
  people,
  onEdit,
  onDelete,
  onReply,
  onReact,
  onResolve,
  uploadsTo,
  highlightedId,
  commentLink,
}: {
  entry: Entry;
  comment: NonNullable<Entry["comment"]>;
  onReact?: (commentId: string, emoji: string, on: boolean) => Promise<void>;
  onResolve?: (commentId: string, on: boolean) => Promise<void>;
  ctx: SentenceContext;
  mentions: MentionContext;
  permissions: EntryPermissions;
  people: readonly Mentionable[];
  onEdit: (commentId: string, body: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  onReply?: (parentId: string, body: string, attachmentIds: string[]) => Promise<void>;
  uploadsTo: { workspaceId: string; taskRef: string } | null;
  highlightedId: string | null;
  commentLink: (entry: { id: string; sequence: number }) => string;
}) {
  const { t } = useTranslation();
  const [replying, setReplying] = useState(false);
  /**
   * Once opened, the box stays mounted, hidden while closed, so its uploads and their drafts
   * survive a Cancel along with the text that shows them.
   */
  const [opened, setOpened] = useState(false);
  /** Bumped to move focus into the box, also when it's already open. */
  const [focusSignal, setFocusSignal] = useState(0);
  const replyButton = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState("");
  const replies = entry.replies ?? [];
  const nameOf = (actorId: string) => ctx.people[actorId]?.name ?? t("timeline.someone");
  // A deleted comment heads its replies, but takes no new ones (FR-018).
  const canReply =
    onReply !== undefined &&
    permissions.canComment &&
    comment.deletedAt === null &&
    !isPending(entry);
  const open = (quote?: string) => {
    if (quote) {
      setText(
        (now) => `${now}${now && !now.endsWith("\n\n") ? "\n\n" : ""}${quoteMarkdown(quote)}`,
      );
    }
    setOpened(true);
    setReplying(true);
    setFocusSignal((n) => n + 1);
  };
  const close = () => {
    setReplying(false);
    // Back to where the reply started, not the page's top.
    replyButton.current?.focus();
  };
  const actions = canReply ? { onReply: () => open(), onQuote: (q: string) => open(q) } : {};
  /**
   * A resolved thread folds into one line until "Show" (FR-016, SC-004); a link to one of its
   * replies opens it, so the reply can be shown.
   */
  const linksIn = replies.some((r) => r.id === highlightedId);
  const [showing, setShowing] = useState(linksIn);
  useEffect(() => {
    if (linksIn) setShowing(true);
  }, [linksIn]);
  const [threadError, setThreadError] = useState<string | null>(null);
  const changeThread = async (on: boolean) => {
    setThreadError(null);
    try {
      await onResolve?.(comment.id, on);
    } catch (e) {
      setThreadError(
        e instanceof ApiError && e.status < 500 && e.message
          ? e.message
          : t("comments.resolveFailed"),
      );
    }
  };
  const canResolve =
    onResolve !== undefined &&
    permissions.canComment &&
    comment.deletedAt === null &&
    !isPending(entry);
  const reacting = onReact
    ? { onReact: (commentId: string, emoji: string, on: boolean) => onReact(commentId, emoji, on) }
    : {};
  const resolved = comment.resolved;

  if (resolved && !showing) {
    return (
      <li
        id={entryDomId(entry.id)}
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-sm text-muted ${
          entry.id === highlightedId ? HIGHLIGHT : ""
        }`}
      >
        <span className="min-w-0 break-words">
          {t("comments.resolvedLine", {
            actor: nameOf(resolved.by),
            author: nameOf(comment.authorId),
          })}
          {" · "}
          {t("comments.replyCount", { count: replies.length })}
        </span>
        <span className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => setShowing(true)}>
            {t("comments.show")}
          </Button>
          {canResolve ? (
            <Button variant="ghost" size="sm" onClick={() => void changeThread(false)}>
              {t("comments.reopen")}
            </Button>
          ) : null}
        </span>
        {threadError ? <ErrorText>{threadError}</ErrorText> : null}
      </li>
    );
  }

  const entryFor = (item: Entry | Reply, sequence: number) => {
    const person = ctx.people[item.actorId];
    return {
      authorName: person?.name ?? t("timeline.someone"),
      authorImage: person?.image ?? null,
      inWorkspace: person?.inWorkspace ?? true,
      via: viaFor(item as Entry, t),
      link: commentLink({ id: item.id, sequence }),
      highlighted: item.id === highlightedId,
    };
  };

  return (
    <CommentEntry
      entry={entry}
      comment={comment}
      {...entryFor(entry, entry.sequence)}
      mentions={mentions}
      permissions={permissions}
      people={people}
      onEdit={onEdit}
      onDelete={onDelete}
      replyButtonRef={replyButton}
      nameOf={nameOf}
      {...reacting}
      {...(canResolve
        ? {
            onResolve: (on: boolean) => {
              if (!on) setShowing(false);
              return changeThread(on);
            },
          }
        : {})}
      {...actions}
    >
      {threadError ? <ErrorText>{threadError}</ErrorText> : null}
      {resolved && showing ? (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setShowing(false)}>
            {t("comments.hide")}
          </Button>
        </div>
      ) : null}
      {replies.length > 0 ? (
        <ul
          aria-label={t("comments.replies", { name: nameOf(comment.authorId) })}
          className="flex flex-col"
        >
          {replies.map((reply) =>
            reply.comment ? (
              <CommentEntry
                key={reply.id}
                entry={reply as Entry}
                comment={reply.comment}
                // A reply's link loads the timeline down to its thread (research R6).
                {...entryFor(reply, entry.sequence)}
                mentions={mentions}
                permissions={permissions}
                people={people}
                onEdit={onEdit}
                onDelete={onDelete}
                nameOf={nameOf}
                {...reacting}
                {...actions}
              />
            ) : null,
          )}
        </ul>
      ) : null}
      {opened && canReply ? (
        <div hidden={!replying}>
          <CommentComposer
            people={people}
            uploadsTo={uploadsTo}
            label={t("comments.replyLabel", { name: nameOf(comment.authorId) })}
            sendLabel={t("comments.reply")}
            value={text}
            onValueChange={setText}
            onCancel={close}
            focusSignal={focusSignal}
            onSubmit={async (body, attachmentIds) => {
              await onReply?.(comment.id, body, attachmentIds);
              close();
            }}
          />
        </div>
      ) : null}
    </CommentEntry>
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
  onReply,
  onQuote,
  children,
  replyButtonRef,
  nameOf,
  onReact,
  onResolve,
}: {
  /** People's current names, for who reacted. */
  nameOf: (userId: string) => string;
  onReact?: (commentId: string, emoji: string, on: boolean) => Promise<void>;
  /** Only on a top-level comment: resolves (`true`) or reopens its thread. */
  onResolve?: (on: boolean) => Promise<void>;
  /** The "Reply" button, which focus returns to when the reply box closes. */
  replyButtonRef?: Ref<HTMLButtonElement>;
  highlighted: boolean;
  link: string;
  /** Opens the thread's reply box; absent where replying isn't possible. */
  onReply?: () => void;
  /** Opens the reply box with this text quoted. */
  onQuote?: (text: string) => void;
  /** The thread under a top-level comment. */
  children?: ReactNode;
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
  const canQuote = onQuote !== undefined && !deleted && !pending;
  const body = useRef<HTMLDivElement>(null);
  /** Text selected inside this comment's body, which "Quote" can take (FR-014). */
  const [selected, setSelected] = useState("");
  useEffect(() => {
    if (!canQuote) return;
    const onChange = () => {
      const selection = document.getSelection();
      const box = body.current;
      const inside =
        selection !== null &&
        box !== null &&
        !selection.isCollapsed &&
        box.contains(selection.anchorNode) &&
        box.contains(selection.focusNode);
      setSelected(inside ? selection.toString().trim() : "");
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [canQuote]);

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
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="rounded-lg border border-line bg-surface-raised px-3 py-2">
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
                  {canQuote ? (
                    <MenuItem onClick={() => onQuote?.(comment.body ?? "")}>
                      {t("comments.quote")}
                    </MenuItem>
                  ) : null}
                  {onResolve ? (
                    <MenuItem onClick={() => void onResolve(comment.resolved === null)}>
                      {comment.resolved === null ? t("comments.resolve") : t("comments.reopen")}
                    </MenuItem>
                  ) : null}
                  {canEdit ? (
                    <MenuItem onClick={startEditing}>{t("comments.edit")}</MenuItem>
                  ) : null}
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
            <div className="mt-1" ref={body}>
              <MarkdownView source={comment.body ?? ""} mentions={mentions} />
              <CommentFiles commentId={comment.id} />
            </div>
          )}
        </div>
        {!deleted && !pending && !editing ? (
          <ReactionBar
            reactions={comment.reactions}
            me={permissions.me}
            canReact={permissions.canComment && onReact !== undefined}
            nameOf={nameOf}
            onToggle={(emoji, on) => onReact?.(comment.id, emoji, on) ?? Promise.resolve()}
          />
        ) : null}
        {onReply && !editing && !deleted && !pending ? (
          <div className="flex gap-1">
            <Button ref={replyButtonRef} variant="ghost" size="sm" onClick={onReply}>
              {t("comments.reply")}
            </Button>
            {selected ? (
              <Button
                variant="ghost"
                size="sm"
                // Keeps the selection while the button is pressed.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onQuote?.(selected)}
              >
                {t("comments.quote")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {children}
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
