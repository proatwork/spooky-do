/**
 * The box for a new comment (feature 004 contracts/ui-contract.md "Composer"): Markdown, "@" for
 * mentions, Ctrl or Cmd+Enter sends. Its text is its own state, never part of a query, so live
 * refetches can't touch what someone is typing (FR-024). A refused comment comes back into the box.
 */
import { commentBodyProblem } from "@ppm/shared";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { Button } from "../ui/button";
import { ErrorText, LABEL_CLASS } from "../ui/field";
import { type Mentionable, MentionTextarea } from "../ui/mention-textarea";

export function CommentComposer({
  people,
  onSubmit,
}: {
  people: readonly Mentionable[];
  /** Rejects when the comment wasn't saved. */
  onSubmit: (body: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  function problemMessage(body: string): string | null {
    const problem = commentBodyProblem(body);
    if (!problem) return null;
    return problem.reason === "empty"
      ? t("comments.empty")
      : t("comments.tooLong", { length: problem.count });
  }

  async function send() {
    const problem = problemMessage(text);
    setError(problem);
    if (problem) return;
    const sent = text;
    setText("");
    try {
      await onSubmit(sent);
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
        {t("comments.label")}
      </label>
      <MentionTextarea
        id={`${id}-text`}
        rows={3}
        placeholder={t("comments.placeholder")}
        value={text}
        people={people}
        onValueChange={(next) => {
          setText(next);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send();
          }
        }}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        aria-invalid={error ? true : undefined}
        className="min-h-20"
      />
      <p id={`${id}-hint`} className="text-xs text-muted">
        {t("comments.hint")}
      </p>
      {error ? (
        <div id={`${id}-error`}>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : null}
      <div>
        <Button type="submit">{t("comments.send")}</Button>
      </div>
    </form>
  );
}
