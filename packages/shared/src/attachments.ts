/**
 * Attachments and rich comments (feature 008 data-model.md "Shared constants", research R2–R13).
 * Shared by the API, which enforces them, and the web app, which explains them.
 */

/** Decimal units, as the limits are stated ("25 MB") and shown by `formatBytes`. */
const MB = 1000 * 1000;
const GB = 1000 * MB;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The six reactions (spec Clarifications, owner 2026-12-01), in display order. */
export const REACTIONS = ["👍", "👎", "😄", "🎉", "❤️", "👀"] as const;
export type Reaction = (typeof REACTIONS)[number];
export const isReaction = (value: string): value is Reaction =>
  (REACTIONS as readonly string[]).includes(value);

/** The Workers request body limit on the Free and Pro plans caps built-in uploads (R2). */
export const MAX_BUILTIN_FILE_BYTES = 100 * MB;
export const DEFAULT_MAX_FILE_BYTES = 25 * MB;
export const DEFAULT_WORKSPACE_QUOTA_BYTES = 5 * GB;
/** A single S3 PUT takes at most 5 GiB (R3); 5 GB stays under it. */
export const MAX_DIRECT_FILE_BYTES = 5 * GB;
/** How long a direct-upload permit lasts (FR-027). */
export const UPLOAD_PERMIT_SECONDS = 15 * 60;
/** Drafts and unfinished uploads older than this are deleted (R5, R11). */
export const ABANDONED_UPLOAD_MS = DAY_MS;
/** A removed file's content is kept this long, matching backups (FR-010). */
export const REMOVED_FILE_KEEP_MS = 35 * DAY_MS;
export const MAX_FILES_PER_COMMENT = 20;
/** References looked up in one request (R8). */
export const MAX_TASK_REFS = 50;
/** data-model.md `attachment.name`. */
export const MAX_ATTACHMENT_NAME_LENGTH = 255;
/** The name of a file that came without one (spec Edge Cases). */
export const UNNAMED_FILE = "file";

/** Types that show a preview, recognised by content (FR-004, data-model.md `attachment.preview_type`). */
export const PREVIEW_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export type PreviewType = (typeof PREVIEW_TYPES)[number];

export type AttachmentKind = "file" | "dropbox";

const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
const BYTES_PER_UNIT = 1000;

/** A size such as "1.2 GB", in decimal units (features 008 and 015). */
export function formatBytes(bytes: number, language: string): string {
  let value = bytes;
  let unit = 0;
  while (value >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT;
    unit++;
  }
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: BYTE_UNITS[unit],
    unitDisplay: "short",
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
}

/**
 * The name as stored: no folders, no control characters, trimmed, at most 255 characters with the
 * extension kept, and "file" when nothing is left (spec Edge Cases).
 */
export function attachmentName(raw: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? "")
    // Control characters, and the invisible and direction-changing ones that can disguise an
    // extension ("invoice\u202Egpj.exe" shows as "invoiceexe.jpg").
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what we drop.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .trim();
  const chars = [...base];
  if (chars.length === 0) return UNNAMED_FILE;
  if (chars.length <= MAX_ATTACHMENT_NAME_LENGTH) return base;
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? [...base.slice(dot)] : [];
  // An "extension" longer than a few characters isn't one worth keeping.
  const keep = ext.length > 0 && ext.length <= 16 ? ext : [];
  return chars.slice(0, MAX_ATTACHMENT_NAME_LENGTH - keep.length).join("") + keep.join("");
}

/** Dropbox's own addresses for shared links (research R13). */
export const DROPBOX_HOSTS = ["www.dropbox.com", "dropbox.com"] as const;
const DROPBOX_PATHS = ["/s/", "/scl/fi/", "/scl/fo/", "/sh/"];

/** True for an https link to a shared Dropbox file or folder (FR-029). */
export function isDropboxLink(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (DROPBOX_HOSTS as readonly string[]).includes(url.hostname) &&
    // The shared item's ID: a first path segment after the prefix that isn't empty.
    DROPBOX_PATHS.some(
      (p) =>
        url.pathname.startsWith(p) && (url.pathname.slice(p.length).split("/")[0] ?? "") !== "",
    )
  );
}

/**
 * The file name a Dropbox link ends in, for the name field (spec US9). Only a link to a file
 * names one (`/scl/fi/{id}/{name}`, `/s/{id}/{name}`); folders and other links get the plain
 * "file", never a piece of the link, which can be an ID or a key (FR-030).
 */
export function dropboxLinkName(value: string): string {
  try {
    const segments = new URL(value).pathname.split("/").filter(Boolean);
    const named =
      (segments[0] === "scl" && segments[1] === "fi" && segments.length === 4) ||
      (segments[0] === "s" && segments.length === 3);
    return named ? attachmentName(decodeURIComponent(segments.at(-1) ?? "")) : UNNAMED_FILE;
  } catch {
    return UNNAMED_FILE;
  }
}

/** Images in text point at attachments as `attachment:<id>` (research R5). */
export const ATTACHMENT_SCHEME = "attachment:";
const ATTACHMENT_ID = /^[A-Za-z0-9]{32}$/;

/** The attachment ID in an image source, or null for anything else. */
export function attachmentIdFromSrc(src: string): string | null {
  if (!src.startsWith(ATTACHMENT_SCHEME)) return null;
  const id = src.slice(ATTACHMENT_SCHEME.length);
  return ATTACHMENT_ID.test(id) ? id : null;
}

/** The Markdown put in the text for a pasted or dropped image (FR-011). */
export function attachmentMarkdown(name: string, id: string): string {
  const alt = name.replace(/[\\[\]]/g, (c) => `\\${c}`);
  return `![${alt}](${ATTACHMENT_SCHEME}${id})`;
}

/** Where a file's content is downloaded (contracts/http-api.md). */
export const attachmentContentPath = (workspaceId: string, attachmentId: string) =>
  `/api/workspaces/${encodeURIComponent(workspaceId)}/attachments/${encodeURIComponent(attachmentId)}/content`;
