/**
 * A comment's reactions (feature 008 User Story 5, FR-015): each emoji with its count, a label
 * naming who reacted on hover and focus, and, for Members and Admins, toggling their own and
 * "Add reaction" with the six. Reactions notify nobody (spec Clarifications).
 */
import { REACTIONS } from "@ppm/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { ErrorText } from "../ui/field";
import { Menu, MenuItem } from "../ui/menu";

export interface CommentReaction {
  emoji: string;
  userIds: readonly string[];
}

export function ReactionBar({
  reactions,
  me,
  canReact,
  nameOf,
  onToggle,
}: {
  reactions: readonly CommentReaction[];
  me: string;
  canReact: boolean;
  nameOf: (userId: string) => string;
  /** Adds (`on`) or removes the person's own reaction; rejects when it wasn't saved. */
  onToggle: (emoji: string, on: boolean) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (reactions.length === 0 && !canReact) return null;
  const names = (userIds: readonly string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(userIds.map(nameOf));

  async function toggle(emoji: string, on: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onToggle(emoji, on);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status < 500 && e.message
          ? e.message
          : t("comments.reactFailed"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    // Each reaction names itself ("Ana and Bo reacted with 👍"), so the row needs no label.
    <div className="flex flex-wrap items-center gap-1">
      {reactions.map((r) => {
        const mine = r.userIds.includes(me);
        const label = t("comments.reactedWith", { names: names(r.userIds), emoji: r.emoji });
        const content = (
          <>
            <span aria-hidden="true">{r.emoji}</span>
            <span className="text-xs tabular-nums">{r.userIds.length}</span>
          </>
        );
        const look =
          "inline-flex min-h-7 items-center gap-1 rounded-full border px-2 text-sm text-ink";
        return canReact ? (
          <button
            key={r.emoji}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={mine}
            disabled={busy}
            onClick={() => void toggle(r.emoji, !mine)}
            className={`${look} ${mine ? "border-accent bg-accent-soft" : "border-line hover:bg-hover"}`}
          >
            {content}
          </button>
        ) : (
          // Readers who can't react still learn who did, by hovering or focusing (US5 scenario 2).
          <button
            key={r.emoji}
            type="button"
            title={label}
            aria-label={label}
            aria-disabled="true"
            className={`${look} cursor-default border-line`}
          >
            {content}
          </button>
        );
      })}
      {canReact ? (
        <Menu
          label={t("comments.addReaction")}
          ariaLabel={t("comments.addReaction")}
          triggerClassName="min-h-7 px-2 text-sm text-muted"
          trigger={<span aria-hidden="true">☺+</span>}
        >
          {REACTIONS.map((emoji) => {
            const mine = reactions.some((r) => r.emoji === emoji && r.userIds.includes(me));
            return (
              <MenuItem key={emoji} onClick={() => void toggle(emoji, !mine)}>
                {emoji}
              </MenuItem>
            );
          })}
        </Menu>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </div>
  );
}
