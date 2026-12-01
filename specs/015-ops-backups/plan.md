# Implementation Plan: Operations and Backups

**Branch**: `015-ops-backups` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## Summary

- **Backups** (research R1–R5): the daily cron starts a backup row. Each step on a new
  `ppm-backups` queue then does one of three things:
  - writes the schema piece;
  - pages through the next tables in `rowid` order and writes a gzip SQL piece to a new
    `BACKUPS` R2 bucket;
  - writes the final piece with indexes, triggers and row counts.

  `lib/sql-dump.ts` is a pure module that turns rows into restorable SQL, with every statement
  under 100 KB. Retention keeps 35 daily backups and 12 monthly ones.
- **Admin → Backups** (R6): lists backups and the database size, offers "Back up now", and
  downloads a backup as one `.sql.gz` made of the pieces joined in order. Failures email the
  deployment admins.
- **Rehearsal** (R7):
  - a workerd test backs up, wipes, restores and compares;
  - `pnpm backup:verify` checks a downloaded file in local SQLite.
- **Upgrade test** (R8): `pnpm upgrade:test` checks that released migrations are unchanged. It
  then applies every migration with seed data inserted at a fixed level, and checks that the
  data survives. CI runs it.
- **Housekeeping** (R9): expired sessions, verification codes and old lockout counters are
  deleted daily.

## Technical Context

- **Dependencies:** none new. The verify and upgrade scripts use Node's built-in `node:sqlite`
  (FTS5 included).
- **Storage:**
  - D1: migration `0012_backups.sql` adds the `backup` table and rebuilds `audit_log_entry`
    with `backup.started` and `backup.downloaded`; `0013_backup_pieces.sql` adds the pieces'
    keys (review fix);
  - R2: a new bucket, `ppm-backups`, behind a `BackupStore` port.
- **Platform:**
  - the `BACKUP_QUEUE` producer and the `ppm-backups` consumer, with a DLQ;
  - the daily cron starts backups;
  - `deploy.yml` creates the queue and the bucket.
- **Testing:**
  - Vitest in workerd: the job, rehearsal, retention, routes and budgets;
  - Vitest for the dump module;
  - jsdom for the page;
  - Node scripts run in CI.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | Queue steps and a cron, with no long CPU. R2 sits behind a port |
| II | One D1 | ✅ | A scheduled export to R2 covers retention past Time Travel. Restores are rehearsed in CI. The upgrade test is real. Retention covers the remaining tables; `change_event` is kept as history (justified below) |
| III | Contract | ✅ | Admin routes are in OpenAPI, the scope map (closed to plugins), the matrix and the living contract |
| VII | Security | ✅ | Deployment admins only. Starts and downloads are audited. Session and verification data are left out of backups. Secrets stay encrypted |
| X | Budgets | ✅ | Per spec. Every backup step is bounded by queries and bytes |
| XI | Tests | ✅ | Rehearsal, dump edge cases (100 KB, multi-byte, newlines, blobs, FTS) and job idempotency |
| XIII | Communication | ✅ | Spec Communication rows match the catalogues. The failure email is sent |
| XVII | Reuse | ✅ | The email sender, audit, ports, the queue pattern and the `rowid` cursors |

### Custom modules

| Module | Why hand-written | research.md |
|---|---|---|
| `apps/server/src/lib/sql-dump.ts` | No library writes D1-restorable SQL from Worker rows under D1's 100 KB statement limit | R2 |

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| `change_event` has no cleanup job | It is every task's history, which is never deleted (XIII). Its size is watched on the Backups page | Deleting old history breaks timelines and activity |
| A backup isn't a point-in-time snapshot | D1 can't read at a past point, and D1's export makes the database unavailable while it runs | D1's REST export (R1) |
| `audit_log_entry` rebuilt again | SQLite can't change a CHECK | Leaving backup downloads unaudited |
