/**
 * Comments and mentions (feature 004 data-model.md `comment`, `comment_mention`; research R6 and
 * R12). Shared by the API, which enforces them, and the web app, which explains them.
 */
import { z } from "zod";

/** data-model.md `comment.body`: 1–10,000 characters after trimming (spec FR-002). */
export const MAX_COMMENT_LENGTH = 10_000;

/** Entries per page of a task's timeline or a project's activity (research R9). */
export const TIMELINE_PAGE_SIZE = 50;

/** How much of a comment the project's activity shows (spec FR-018, contracts "ActivityEntry"). */
export const ACTIVITY_EXCERPT_LENGTH = 280;

/** Why a comment body was refused (contracts/http-api.md `VALIDATION_FAILED` details). */
export type CommentBodyProblem = "empty" | "tooLong";

/** Characters as people count them: code points, not UTF-16 units. */
export const commentLength = (text: string) => [...text].length;

/** `null` when the body is fine, otherwise why not and how long it is after trimming. */
export function commentBodyProblem(
  body: string,
): { reason: CommentBodyProblem; count: number } | null {
  const count = commentLength(body.trim());
  if (count === 0) return { reason: "empty", count };
  if (count > MAX_COMMENT_LENGTH) return { reason: "tooLong", count };
  return null;
}

/** The body as stored: trimmed, 1–10,000 characters. Issue messages are the problem reason. */
export const commentBodySchema = z
  .string()
  .transform((value) => value.trim())
  .superRefine((value, ctx) => {
    const problem = commentBodyProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem.reason });
  });

/**
 * A mention as stored in a comment: `@[Ana Pop](mention:USER_ID)`. The label is only a fallback;
 * screens show the person's current name. IDs have `newId()`'s shape: 32 letters and digits.
 */
export const MENTION_ID_PATTERN = /^[A-Za-z0-9]{32}$/;
export const MENTION_PATTERN = /@\[([^\]\n]{1,100})\]\(mention:([A-Za-z0-9]{32})\)/g;

/** The token the composer inserts for a person. `]` and line breaks can't appear in a label. */
export function mentionToken(userId: string, name: string): string {
  const label =
    name
      .replace(/[\]\n\r]/g, " ")
      .slice(0, 100)
      .trim() || "?";
  return `@[${label}](mention:${userId})`;
}

/** The people a comment mentions, each once, in order of first mention (spec FR-011). */
export function parseMentions(text: string): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(MENTION_PATTERN)) ids.add(match[2] as string);
  return [...ids];
}
