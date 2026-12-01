/**
 * Task references in text (feature 008 research R8): `ONB-7` and this deployment's task links
 * become chips with the task's title and status. Keys follow `PROJECT_KEY_PATTERN`.
 */
import { MAX_TASK_REFS } from "./attachments";

/** A project key, a hyphen and a task number, standing alone. */
export const TASK_REF_PATTERN =
  /(?<![A-Za-z0-9-])([A-Z][A-Z0-9]{1,5})-([1-9]\d{0,6})(?![A-Za-z0-9-])/g;

/** An opening or closing code fence: its marker character and length (CommonMark 4.5). */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** Inline code: a run of backticks and the next run of the same length (CommonMark 6.1). */
const INLINE_CODE = /(`+)[\s\S]*?(?<!`)\1(?!`)/g;

/** The distinct references in a text, in order, outside code, at most `MAX_TASK_REFS`. */
export function findTaskRefs(text: string): string[] {
  const found = new Set<string>();
  let fence: { char: string; length: number } | null = null;
  let previousBlank = true;
  for (const line of text.split("\n")) {
    const marker = FENCE.exec(line)?.[1];
    if (fence) {
      // Only a fence of the same character, at least as long, closes it.
      if (marker && marker[0] === fence.char && marker.length >= fence.length) fence = null;
      previousBlank = true;
      continue;
    }
    if (marker) {
      fence = { char: marker[0] as string, length: marker.length };
      continue;
    }
    // Indented code starts only after a blank line; elsewhere indentation continues a paragraph.
    const indented: boolean = /^( {4}|\t)/.test(line) && previousBlank;
    previousBlank = line.trim() === "" || indented;
    if (indented) continue;
    for (const m of line.replace(INLINE_CODE, " ").matchAll(TASK_REF_PATTERN)) {
      found.add(m[0]);
      if (found.size === MAX_TASK_REFS) return [...found];
    }
  }
  return [...found];
}

/** The reference in a link to a task of this deployment (`/workspace/{id}/t/{ref}`), or null. */
export function taskRefFromLink(
  href: string,
  origin: string,
): { workspaceId: string; ref: string } | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const m = /^\/workspace\/([^/]+)\/t\/([^/]+)\/?$/.exec(url.pathname);
  if (!m) return null;
  try {
    const ref = decodeURIComponent(m[2] as string);
    if (!new RegExp(`^${TASK_REF_PATTERN.source}$`).test(ref)) return null;
    return { workspaceId: decodeURIComponent(m[1] as string), ref };
  } catch {
    // A malformed escape in someone's link isn't a task link.
    return null;
  }
}
