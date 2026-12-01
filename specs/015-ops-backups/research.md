# Research: Operations and Backups

## R1 Who writes the backup

- **Decision:** the Worker writes it from its own binding, in queue steps.
- **Rationale** (Cloudflare docs, 2026-12-01):
  - D1's REST export makes the database "unavailable for queries" while it runs, for an
    undocumented time.
  - Its default format fails on FTS5 virtual tables, and the format that includes them can't
    be imported into D1.
  - It needs an API token secret, and it can't run under `wrangler dev` or in tests.
  - The binding's `dump()` only works on alpha databases.
- **Cost:** a backup isn't a snapshot. Child tables are written before their parents and the
  restore defers foreign keys, which keeps it restorable (spec Clarifications).

## R2 The SQL file

- **Decision:** `lib/sql-dump.ts` (pure, unit-tested). The file has one statement per line,
  in this order:
  1. a header comment `-- ppm-backup v1 {json}`;
  2. `PRAGMA defer_foreign_keys = true;`;
  3. `CREATE TABLE` and `CREATE VIRTUAL TABLE` statements from `sqlite_master`, with newlines
     collapsed;
  4. the staging table `_ppm_restore_value`;
  5. the data;
  6. the indexes, triggers and views;
  7. `DROP TABLE _ppm_restore_value;`;
  8. a trailer comment `-- ppm-backup rows {json}`.
- **Values:**
  - `NULL` and numbers as written;
  - text quoted with `''`, where newline and carriage return become `' || char(10) || '`;
  - blobs as `X'…'`.
- **Rows:**
  - `rowid` is inserted explicitly, unless the table has an `INTEGER PRIMARY KEY` alias.
  - The search mapping tables and FTS tables keep their rowids, so the index stays consistent.
- **Long rows:** a statement over 90,000 bytes moves every text value over 1,000 bytes into
  `_ppm_restore_value`. Each value is written in pieces of at most 30,000 bytes (one insert,
  then `UPDATE … SET v = v || …`). The row's insert then reads each value with
  `(SELECT v FROM _ppm_restore_value WHERE k = '…')`, and the staging rows are deleted. Checks
  such as `json_valid` see whole values.
- **Excluded:**
  - **Data:** `session`, `verification` and `login_attempt`.
  - **Tables:** `sqlite_*`, `_cf_*`, and FTS internal tables (`<fts>_data`, `_idx`,
    `_content`, `_docsize`, `_config`).
  - **WITHOUT ROWID:** a table of this kind that isn't excluded fails the backup with its name.

## R3 Steps and idempotency

- **Decision:** `backup` holds `step`, `table_index`, `after_rowid`, the row counts, the pieces
  and the bytes. A message `{ kind: "step", backupId }`:
  - loads the running backup;
  - does the work for piece `step`:
    - step 0 is the schema, which also stores the table plan;
    - later steps write data until 4 MB of SQL or 150 queries;
    - the last step writes the indexes and trailer;
  - writes `backups/<id>/<step, 5 digits>-<random>.sql.gz`;
  - updates the row only `where step = :step`, adding the key to `piece_keys` (0013), then
    enqueues the next step.

  A step delivered twice writes two keys; the one that loses the update deletes its own piece and
  enqueues nothing, so the recorded pieces always match the recorded progress. Retention deletes
  everything under `backups/<id>/`, so a piece left by a failed step goes too.
- **Plan order:** tables that reference others (`PRAGMA foreign_key_list`) come before the
  tables they reference. A self-reference is ignored.
- **Failure:** a thrown step is retried 5 times, a minute apart (6 attempts). On the last one, the
  backup is marked failed with the error's message, cut to 500 characters, and the admins are
  emailed. The daily job also fails a running backup with no progress for 6 hours.
- **One at a time:** a partial unique index on `backup(status) where status = 'running'`.

## R4 Gzip and download

- **Decision:**
  - Each piece is a single gzip member, made with `CompressionStream`, and is written with a
    known length.
  - Gzip members joined end to end are a valid gzip file (RFC 1952), so the download streams
    the pieces in order with no re-compression.
  - The file is `ppm-backup-<YYYY-MM-DD>-<id8>.sql.gz`.

## R5 Retention

- **Decision:** the daily job keeps:
  - the newest 35 complete backups;
  - the first complete backup of each of the last 12 calendar months (UTC);
  - every running backup;
  - failed backups younger than 35 days.

  Everything else loses its pieces, then its row. A backup started in the last 35 days is never
  deleted, so a download in progress stays whole.

## R6 Database size

- **Decision:** D1 reports the database size after each query (`meta.size_after`). The list
  route reads it from the query it already runs. The warning is at 8 GB (`DATABASE_WARN_BYTES`),
  against the 10 GB limit (`DATABASE_LIMIT_BYTES`).

## R7 Rehearsal

- **In workerd:**
  1. Seed varied data.
  2. Run every step.
  3. Gunzip the pieces and take each table's rows and a search result.
  4. Drop every table, index and trigger, then run the file one line at a time.
  5. Compare the rows and the search result.
- **`scripts/backup-verify.ts`:**
  1. Gunzip the file into an in-memory `node:sqlite` database.
  2. Run `integrity_check` and `foreign_key_check`.
  3. Compare the trailer's row counts.
  4. Print the table counts and "Backup is valid.", or the problems with exit code 1.

## R8 Upgrade test

- **Decision:** `scripts/upgrade-test.ts`, run as `pnpm upgrade:test [ref]`:
  1. **Pick the previous release:** the nearest `v*` tag (`git describe`), or `git merge-base HEAD origin/main`
     (falling back to `main`).
  2. **Migrations are append-only:** every migration file at that ref must exist byte for byte
     at HEAD.
  3. **Apply with seed data:** apply HEAD's migrations in order to in-memory SQLite. After
     `0010_webhooks.sql` (`SEED_AFTER`), insert `scripts/upgrade-seed.sql`. Record row counts.
  4. **Check:** apply the rest, then require `integrity_check`, `foreign_key_check` and no
     seeded table losing rows.
- **Rationale:** every migration after the seed level runs on real-looking data, and a released
  migration can't be edited. The CI placeholder job becomes this.

## R9 Housekeeping

- **Decision:** the daily job deletes:
  - `session` rows with `expiresAt < now`;
  - `verification` rows with `expiresAt < now`;
  - `login_attempt` rows whose window started more than a day ago and that aren't locked now.
