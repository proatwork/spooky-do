/** Feature 015 (operations and backups): retention, warnings and limits shared by server and web. */

/** Complete backups kept by age (research R5). */
export const BACKUP_KEEP_NEWEST = 35;
/** Months for which the first complete backup is kept (research R5). */
export const BACKUP_KEEP_MONTHS = 12;
/** Failed backups stay listed this long, so their reason can be read. */
export const BACKUP_FAILED_KEEP_DAYS = 35;
/** Admin warns when no backup has completed for this long (FR-008). */
export const BACKUP_OVERDUE_MS = 48 * 60 * 60 * 1000;
/** A running backup with no progress for this long is marked failed by the daily job. */
export const BACKUP_STALLED_MS = 6 * 60 * 60 * 1000;
/** D1's database size limit on the Paid plan. */
export const DATABASE_LIMIT_BYTES = 10_000_000_000;
/** Admin → Backups warns from this size (FR-008). */
export const DATABASE_WARN_BYTES = 8_000_000_000;
/** How many backups the list shows. */
export const BACKUP_LIST_LIMIT = 50;
