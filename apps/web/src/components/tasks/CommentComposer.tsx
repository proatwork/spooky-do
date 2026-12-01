/**
 * The box for a new comment (feature 004 contracts/ui-contract.md "Composer"): Markdown, "@" for
 * mentions, Ctrl or Cmd+Enter sends. Its text is its own state, never part of a query, so live
 * refetches can't touch what someone is typing (FR-024). A refused comment comes back into the box.
 * Files pasted, dropped or attached upload as drafts the posted comment claims (feature 008
 * research R5); posting waits for them (FR-011).
 */
import { commentBodyProblem } from "@ppm/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { useTextUploads } from "../../lib/text-uploads";
import { AttachIcon } from "../icons";
import { Button } from "../ui/button";
import { ErrorText, LABEL_CLASS } from "../ui/field";
import { type Mentionable, MentionTextarea } from "../ui/mention-textarea";
import { TextUploadList } from "../ui/text-upload-list";

export function CommentComposer({
  people,
  uploadsTo = null,
  onSubmit,
  label,
  sendLabel,
  value,
  onValueChange,
  onCancel,
  autoFocus = false,
  focusSignal = 0,
}: {
  people: readonly Mentionable[];
  /** The task pasted and attached files go to, as the comment's drafts. */
  uploadsTo?: { workspaceId: string; taskRef: string } | null;
  /** Rejects when the comment wasn't saved. */
  onSubmit: (body: string, attachmentIds: string[]) => Promise<void>;
  /** The box's label and the send button's text; "Add a comment" and "Comment" by default. */
  label?: string;
  sendLabel?: string;
  /** The text, when the box's owner holds it (a reply box takes quotes from outside). */
  value?: string;
  onValueChange?: (update: (text: string) => string) => void;
  /** Shows "Cancel", for a box that can be closed. */
  onCancel?: () => void;
  autoFocus?: boolean;
  /** A new value moves focus into the box, e.g. when "Reply" or "Quote" opens it again. */
  focusSignal?: number;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [ownText, setOwnText] = useState("");
  const text = value ?? ownText;
  const setText = (update: string | ((text: string) => string)) => {
    const next = typeof update === "function" ? update : () => update;
    if (onValueChange) onValueChange(next);
    else setOwnText(next);
  };
  const [error, setError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusSignal > 0) textarea.current?.focus();
  }, [focusSignal]);
  const input = useRef<HTMLInputElement>(null);
  const uploads = useTextUploads({ target: uploadsTo, draft: true, textarea, setText });

  function problemMessage(body: string): string | null {
    const problem = commentBodyProblem(body);
    if (!problem) return null;
    return problem.reason === "empty"
      ? t("comments.empty")
      : t("comments.tooLong", { length: problem.count });
  }

  async function send() {
    if (uploads.busy) return;
    const problem = problemMessage(text);
    setError(problem);
    if (problem) return;
    const sent = text;
    setText("");
    try {
      await onSubmit(
        sent,
        uploads.done.map((f) => f.id),
      );
      uploads.reset();
    } catch (e) {
      // Back in the box, ahead of anything typed since (spec Communication).
      setText((now) => (now ? `${sent}\n\n${now}` : sent));
      const known = e instanceof ApiError && e.status < 500 && e.code !== "UNKNOWN";
      setError(known ? e.message : t("comments.postFailed"));
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label htmlFor={`${id}-text`} className={LABEL_CLASS}>
        {label ?? t("comments.label")}
      </label>
      <MentionTextarea
        ref={textarea}
        id={`${id}-text`}
        // A reply box opens because the person just asked to reply.
        autoFocus={autoFocus}
        rows={3}
        placeholder={t("comments.placeholder")}
        value={text}
        people={people}
        onValueChange={(next) => {
          setText(next);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && onCancel) {
            e.preventDefault();
            // Closes the reply box only; the task drawer around it stays open.
            e.stopPropagation();
            onCancel();
          }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send();
          }
        }}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        aria-invalid={error ? true : undefined}
        className="min-h-20"
        {...(uploadsTo
          ? { onPaste: uploads.onPaste, onDrop: uploads.onDrop, onDragOver: uploads.onDragOver }
          : {})}
      />
      <p id={`${id}-hint`} className="text-xs text-muted">
        {t("comments.hint")}
      </p>
      {error ? (
        <div id={`${id}-error`}>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : null}
      <TextUploadList uploads={uploads} showStored />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={uploads.busy}>
          {sendLabel ?? t("comments.send")}
        </Button>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        ) : null}
        {uploadsTo ? (
          <>
            {/* Reached through the button only: one control, one focus stop. */}
            <input
              ref={input}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="comment-attach-input"
              onChange={(e) => {
                if (e.target.files) uploads.add(Array.from(e.target.files));
                e.target.value = "";
              }}
            />
            <Button variant="ghost" size="sm" onClick={() => input.current?.click()}>
              <AttachIcon />
              {t("files.attach")}
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}
