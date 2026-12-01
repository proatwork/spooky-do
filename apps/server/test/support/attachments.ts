/** Uploads and settings for feature 008's tests. */
import { env } from "cloudflare:workers";
import { ORIGIN } from "./fixtures";

export interface ApiAttachment {
  id: string;
  kind: "file" | "dropbox";
  name: string;
  type: string | null;
  previewType: string | null;
  size: number | null;
  commentId: string | null;
  createdBy: string;
  createdAt: number;
  url: string | null;
}

/** A raw upload as the web app sends it: the file as the body, its name in the query. */
export function uploadRequest(
  workspaceId: string,
  ref: string,
  cookie: string,
  content: Uint8Array | string,
  opts: {
    name?: string;
    type?: string;
    commentId?: string;
    length?: number;
    draft?: boolean;
  } = {},
): Request {
  const body = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const query = new URLSearchParams({ name: opts.name ?? "file.bin" });
  if (opts.type) query.set("type", opts.type);
  if (opts.commentId) query.set("commentId", opts.commentId);
  if (opts.draft) query.set("draft", "true");
  return new Request(`${ORIGIN}/api/workspaces/${workspaceId}/tasks/${ref}/attachments?${query}`, {
    method: "POST",
    headers: {
      cookie,
      origin: ORIGIN,
      "content-type": "application/octet-stream",
      "content-length": String(opts.length ?? body.length),
    },
    body,
  });
}

/** The deployment's file limits, for a test that needs them small. */
export async function setFileLimits(limits: { maxFileBytes?: number; quotaBytes?: number }) {
  await env.DB.prepare(
    "update deployment_settings set max_file_bytes = coalesce(?, max_file_bytes), workspace_quota_bytes = coalesce(?, workspace_quota_bytes)",
  )
    .bind(limits.maxFileBytes ?? null, limits.quotaBytes ?? null)
    .run();
}

export const DEFAULT_LIMITS = { maxFileBytes: 25_000_000, quotaBytes: 5_000_000_000 };

/** Keys stored for a workspace in the built-in bucket. */
export async function storedKeys(workspaceId: string): Promise<string[]> {
  const page = await env.ATTACHMENTS.list({ prefix: `att/${workspaceId}/` });
  return page.objects.map((o) => o.key);
}
