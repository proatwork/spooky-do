/**
 * Deleting files for good (feature 008 research R11, FR-010): drafts and unfinished uploads after
 * a day, removed files after 35 days. The content goes first, then the row, so a store that can't
 * be reached leaves its rows for the next night instead of losing track of the content.
 */
import { ABANDONED_UPLOAD_MS, REMOVED_FILE_KEEP_MS } from "@ppm/shared";
import { storeFor } from "../attachments/stores";
import { deletePurged, purgeCandidates } from "../repositories/attachments";

/** Rows per page, and pages per night: a backlog clears over a few nights, never in one run. */
export const PURGE_PAGE_SIZE = 100;
export const PURGE_MAX_PAGES = 20;

export async function purgeAttachments(env: Env, now: number) {
  let purged = 0;
  let failed = 0;
  for (let page = 0; page < PURGE_MAX_PAGES; page++) {
    const candidates = await purgeCandidates(
      env.DB,
      now - ABANDONED_UPLOAD_MS,
      now - REMOVED_FILE_KEEP_MS,
      PURGE_PAGE_SIZE,
    );
    const done: string[] = [];
    for (const c of candidates) {
      try {
        if (c.objectKey) await storeFor(env, c.locationId).delete(c.objectKey);
        done.push(c.id);
      } catch (error) {
        failed++;
        console.error("attachment purge failed", c.id, String(error));
      }
    }
    await deletePurged(env.DB, done);
    purged += done.length;
    // A short page is the last; a page where nothing could be deleted would only repeat.
    if (candidates.length < PURGE_PAGE_SIZE || done.length === 0) break;
  }
  return { purged, failed };
}
