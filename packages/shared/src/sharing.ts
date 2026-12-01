/**
 * Feature 014 (sharing): the branch name and Markdown a task copies as (research R1, R2), the
 * public link's address, and the mention redaction public descriptions get (R6).
 */
import { ATTACHMENT_SCHEME } from "./attachments";
import { MENTION_PATTERN } from "./comments";
import type { Priority } from "./projects";

/** The longest branch name "Copy branch name" gives (research R1). */
export const BRANCH_NAME_MAX_LENGTH = 60;
/** A public link's random bytes (research R5): 256 bits, base64url in the address. */
export const SHARE_TOKEN_BYTES = 32;
/** Where public links live, in the app and in the API (`/api/share/…`). */
export const SHARE_PATH = "/share/";
/** What a mention reads as on a public page (spec FR-011): no name, no ID. */
export const REDACTED_MENTION = "@…";

const COMBINING_MARKS = /\p{M}+/gu;
const NOT_SLUG = /[^a-z0-9]+/g;

/** "onb-12-fix-login" for ONB-12 "Fix login" (research R1). */
export function branchName(ref: string, title: string): string {
  const prefix = ref.toLowerCase();
  const slug = title
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(NOT_SLUG, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) return prefix;
  const full = `${prefix}-${slug}`;
  if (full.length <= BRANCH_NAME_MAX_LENGTH) return full;
  const cut = full.slice(0, BRANCH_NAME_MAX_LENGTH + 1);
  // Cut at the last hyphen that keeps the name within the limit; never inside the ref.
  const at = cut.lastIndexOf("-");
  return at > prefix.length ? cut.slice(0, at) : prefix;
}

/** Replaces every mention token with `@…`, so a public page shows no names or IDs. */
export function redactMentions(text: string): string {
  return text.replace(MENTION_PATTERN, REDACTED_MENTION);
}

/**
 * A Markdown image, `![alt](src)` or `![alt](<src> "title")`: the alt text (escapes and one level
 * of balanced brackets allowed) and the source, with an optional quoted or parenthesised title.
 */
const MARKDOWN_IMAGE =
  /!\[((?:\\.|\[(?:\\.|[^\]\\])*\]|[^\]\\])*)\]\(\s*(?:<([^>]*)>|([^)\s]*))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
/** Any attachment address left over (a reference definition, a nested image). */
const ATTACHMENT_ADDRESS = new RegExp(`${ATTACHMENT_SCHEME}[A-Za-z0-9]*`, "g");

/**
 * Takes the images out of a text for a public page (feature 008 FR-022, research R15): an
 * attached image becomes `imageWord` ("Image"), so neither the file nor its name shows; any other
 * image becomes its alt text, or `imageWord` when it has none. Any attachment address the image
 * pattern didn't reach becomes `imageWord` too, so no file ID ever shows.
 */
export function redactImages(text: string, imageWord: string): string {
  return text
    .replace(MARKDOWN_IMAGE, (_, alt: string, bracketed?: string, bare?: string) => {
      const src = (bracketed ?? bare ?? "").trim();
      if (src.startsWith(ATTACHMENT_SCHEME)) return imageWord;
      const plain = alt.replace(/\\(.)/g, "$1").trim();
      return plain || imageWord;
    })
    .replace(ATTACHMENT_ADDRESS, imageWord);
}

/** Markdown-escapes text that sits inside a link's `[…]`. */
function escapeLinkText(text: string): string {
  return text.replace(/[\\[\]`]/g, (c) => `\\${c}`);
}

/** What "Copy as Markdown" needs from the task, already in the person's language. */
export interface TaskMarkdownInput {
  ref: string;
  title: string;
  url: string;
  status: string | null;
  priority: Priority;
  /** The translated priority name, used when `priority` isn't "none". */
  priorityName: string;
  due: string | null;
  labels: readonly string[];
  assignees: readonly string[];
  progress: { done: number; total: number };
  description: string | null | undefined;
}

/** The words around the values, from the catalogue (spec Communication). */
export interface TaskMarkdownWords {
  status: string;
  priority: string;
  due: string;
  labels: string;
  assignees: string;
  /** "Subtasks: 2 of 5 done", already filled in. */
  subtasks: (done: number, total: number) => string;
}

/** The task as a Markdown block (research R2): link, properties, subtask progress, description. */
export function taskMarkdown(input: TaskMarkdownInput, words: TaskMarkdownWords): string {
  const properties: string[] = [];
  const add = (name: string, value: string | null) => {
    if (value) properties.push(`**${name}:** ${value}`);
  };
  add(words.status, input.status);
  add(words.priority, input.priority === "none" ? null : input.priorityName);
  add(words.due, input.due);
  add(words.labels, input.labels.join(", "));
  add(words.assignees, input.assignees.join(", "));
  const blocks = [`[${escapeLinkText(`${input.ref} ${input.title}`)}](${input.url})`];
  if (properties.length > 0) blocks.push(properties.join(" · "));
  if (input.progress.total > 0) {
    blocks.push(words.subtasks(input.progress.done, input.progress.total));
  }
  const description = input.description?.trim();
  if (description) blocks.push(description);
  return `${blocks.join("\n\n")}\n`;
}
