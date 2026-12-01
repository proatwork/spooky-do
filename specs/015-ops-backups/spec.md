# Feature Specification: Operations and Backups

**Feature Branch**: `015-ops-backups`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Ops and backups (roadmap row 015, constitution II 'Backups' and 'Migrations', and the retention rule): a scheduled export of the D1 database to R2 for retention beyond Time Travel's 30 days, rehearsed restores, the CI upgrade-from-previous-release test, retention for the remaining growing tables, and a view for deployment admins of backups and database size."

## Clarifications

### Decisions made by the owner

- **Built autonomously** (2026-11-29): Claude decides product questions and records them here.
- **No deploys, no real data** (2026-11-29). Migrations run locally only. Dependency and CI
  changes are allowed and listed in the report.
- **No E2E for now** (2026-11-30): verification is by unit and integration tests only.

### Decisions made while specifying (2026-12-01)

- **The Worker writes the backup itself.** It reads the database through its own binding and
  writes SQL files to a new R2 bucket. It doesn't use D1's export API, for three reasons:
  - D1's export makes the database unavailable for queries while it runs, for an undocumented
    time.
  - D1's export can't export the search index's FTS5 tables in a form D1 can import.
  - D1's export needs a Cloudflare API token as a new secret, and it can't run locally, so a
    restore couldn't be rehearsed in tests.
- **A backup is a SQL file** that `wrangler d1 execute <new-database> --remote --file` restores
  into an empty database:
  - It contains the schema, the data, and then the indexes and triggers, so search triggers
    don't fire during the load.
  - Its migration list is included, so later deploys apply only newer migrations.
  - The search index is restored by inserting into it, which rebuilds it.
  - Every statement stays under D1's 100 KB limit. A longer value, such as a 50,000-character
    description in Cyrillic, is built up in a staging table first and then inserted whole, so
    table checks still pass.
  - It is stored as gzip pieces in R2. The download joins them into one `.sql.gz` file.
- **A backup isn't an instant snapshot.** It is written table by table over a few minutes, at
  03:17 UTC, a quiet hour. Tables with references are written before the tables they refer to,
  and the restore defers foreign-key checks to the end, so a row written meanwhile doesn't
  break the restore. Time Travel stays the tool for exact points in time within 30 days.
- **What a backup leaves out:**
  - Sign-in sessions and verification codes, so a leaked backup can't sign anyone in. People
    sign in again after a restore.
  - Sign-in lockout counters, which are short-lived.
  - The list of backups itself: a backup would record itself as still running. A restored
    database starts with an empty list, and older pieces stay in the bucket.
  - The search index's internal tables, which are rebuilt.

  Passwords are kept as their hashes. Plugin secrets are kept encrypted with `SECRETS_KEY`, so
  a restore needs the same key. Avatars stay in their own R2 bucket and aren't copied.
- **Schedule and retention.** One backup a day, started by the daily cron. The last 35 daily
  backups are kept, plus the first successful backup of each month for 12 months. Failed
  backups are kept for 35 days so their reason stays visible, and their pieces are deleted.
- **Only deployment admins** see backups, start one, and download one. A backup holds every
  workspace's data.
- **"Back up now"** starts a backup at once, unless one is already running. Only one runs at a
  time.
- **A failed backup tells people.** The deployment admins get an email when email is set up
  (feature 007), skipping deactivated admins. Admin → Backups shows the failure and its reason.
  If no backup has succeeded in the last 48 hours, every Admin page shows a warning.
- **Database size.** Admin → Backups shows the database's size against D1's 10 GB limit. At 8 GB
  or more it warns.
- **Rehearsed restores** (constitution II), in three places:
  - An automated test in CI makes a backup of a seeded database, wipes the database, restores
    the file, and checks that every table's rows and the search results come back the same.
  - `pnpm backup:verify <file.sql.gz>` loads a downloaded backup into a local SQLite database.
    It checks integrity, foreign keys and row counts against the counts the file records.
  - The self-hosting docs give a quarterly restore drill into a scratch D1 database.
- **The upgrade-from-previous-release test becomes real.** CI applies the previous release's
  migrations to a fresh local database, adds seed data, and then applies this branch's
  migrations. The previous release is the latest `v*` tag, or the merge-base with `main` while
  no tag exists.
- **Retention for the remaining tables** (constitution II):
  - **Expired sessions and verification codes, and lockout counters older than a day**, are
    deleted by the daily job.
  - **The event outbox and activity are one table, `change_event`.** It is also every task's
    history, which is never deleted (constitution XIII, "Comments are kept forever"). Its
    policy is to keep it while its task or project exists. Its growth is watched through the
    database size warning.
  - Notifications and delivery logs keep their 30 days.

### Decisions made while building (2026-12-01)

- **The scripts use Node's built-in `node:sqlite`** (FTS5 included), not `better-sqlite3`, so
  they need no install and no new dependency.
- **Text with line breaks is written as its bytes** (`CAST(X'…' AS TEXT)`): one expression
  however many lines it has. A chain of `|| char(10) ||` fails SQLite's 1,000-deep expression
  limit after about 500 lines.
- **The schema is copied with its literals untouched.** Whitespace is collapsed only outside
  quotes. A line break inside a quoted name or text in the schema fails the backup with that
  reason; the current schema has none.
- **Orphan cleanup checks each foreign key on its own and aliases the parent**, so two keys to
  the same table (an installation's robot and creator) and a subtask's parent both restore
  correctly. Both bugs were caught by the rehearsals before shipping.
- **Each piece has a unique key**, recorded when its step wins (migration
  `0013_backup_pieces.sql`). A step delivered twice can't overwrite the winner's piece. The
  loser deletes its own, and retention deletes everything under the backup's folder.
- **A step gets 6 attempts**: the first and the queue's 5 retries. The last one records the
  failure.
- **The overdue warning shows at the top of every Admin page**, because Admin has no home page
  of its own (it opens Workspaces).
- **`upgrade:test` picks the nearest `v*` tag** (`git describe`), refuses an unknown ref, and
  checks the seed upgrade on its own when no tag or `main` exists (as in this repository today).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Daily backups land in R2 (Priority: P1) 🎯 MVP

Mira runs the company's deployment. Every night the Worker writes a backup of the database to
the `ppm-backups` bucket. She never has to think about it, and backups older than a month are
still there.

**Why this priority**: Time Travel only reaches 30 days back. Without this, older data can't be
recovered.

**Independent Test**: seed a database and run the daily job. Drain the backup queue. Check that
the bucket holds the pieces, that the backup row says complete with its tables, rows and size,
and that a second run on the same day keeps both.

**Acceptance Scenarios**:

1. **Given** the daily cron, **Then** a backup starts after the retention job, and it ends
   complete within minutes for a database of the defined size.
2. **Given** a backup, **Then** it holds the schema, every table's rows except sessions,
   verification codes, lockout counters and the search index's internal tables, then the
   indexes and triggers, and the row count of every table.
3. **Given** a backup is already running, **When** another is due or requested, **Then** no second
   one starts.
4. **Given** 40 daily backups and backups from earlier months, **When** the daily job runs, **Then**
   it keeps the newest 35 and the first complete backup of each of the last 12 months, and
   deletes the rest with their pieces.
5. **Given** a step fails (R2 or D1 errors), **Then** it is retried. After the last retry, the
   backup ends failed with its reason, and deployment admins are emailed: "The {appName}
   backup failed".

---

### User Story 2 - Restore from a backup (Priority: P1)

The database was damaged two months ago and nobody noticed. Mira downloads that month's backup,
checks it with `pnpm backup:verify`, creates a new D1 database, restores the file into it, and
points the Worker at it.

**Why this priority**: a backup that hasn't been restored is a hope, not a backup (constitution
II: restores MUST be rehearsed).

**Independent Test**: the automated rehearsal. Seed data with long and multi-byte texts,
mentions, labels, plugin settings and comments. Back up, wipe the database, and restore the
file statement by statement. Check every table's row count and contents, and that search
finds the same tasks.

**Acceptance Scenarios**:

1. **Given** a complete backup, **When** a deployment admin downloads it, **Then** they get one
   `ppm-backup-<date>.sql.gz` file.
2. **Given** that file restored into an empty D1 database, **Then** every table has the same
   rows. Search works, and later deploys apply only newer migrations.
3. **Given** `pnpm backup:verify <file>`, **Then** it prints each table's row count, "Backup is
   valid." when integrity, foreign keys and counts all pass, and the problems otherwise. It
   exits non-zero when there are problems.
4. **Given** a value of 50,000 multi-byte characters, **Then** the restore still succeeds and the
   value comes back identical.

---

### User Story 3 - See backups and database health (Priority: P2)

Mira opens Admin → Backups. She sees the last backups with their status, size and rows, when the
next one runs, the database size, and a "Back up now" button.

**Why this priority**: silent backup failures are how backups fail.

**Independent Test**: as a deployment admin, list backups through the API and the page. Start
one, download a complete one, and see a failed one's reason. As anyone else, check you are
refused.

**Acceptance Scenarios**:

1. **Given** Admin → Backups, **Then** it lists backups newest first with their status ("Running",
   "Complete", "Failed"), start time, size and rows, and a "Download" for complete ones.
2. **Given** "Back up now", **Then** a backup starts and shows as running. While one runs, the
   button is disabled and says "A backup is running."
3. **Given** a failed backup, **Then** its row shows "Failed" with its reason.
4. **Given** no backup completed in the last 48 hours, **Then** every Admin page shows "No backup
   has completed in the last 2 days. Check Admin → Backups."
5. **Given** the database is 8 GB or more, **Then** the page warns: "The database is close to D1's
   10 GB limit."
6. **Given** a workspace admin or member, **Then** the backups API refuses them with `FORBIDDEN`,
   and they see no Backups entry.

---

### User Story 4 - Upgrades are tested before release (Priority: P2)

Before a release, CI applies the previous release's migrations to a database with data, then
this release's, and fails if any migration breaks on existing data.

**Independent Test**: run the script locally against the merge-base with `main`.

**Acceptance Scenarios**:

1. **Given** a pull request, **Then** the CI job applies the previous migrations and the seed
   data, then the new migrations, and passes only if all of them apply and the database types
   match.

---

### User Story 5 - The database doesn't fill with expired rows (Priority: P3)

**Acceptance Scenarios**:

1. **Given** sessions and verification codes past their expiry, and lockout counters older than a
   day, **When** the daily job runs, **Then** they are deleted, and live ones are kept.

---

### Edge Cases

- **A backup is running when the next day's cron fires**: no second backup starts.
- **The Worker restarts in the middle of a backup**: the queue redelivers. The step rewrites the
  same piece, because piece names come from the backup's progress.
- **A table added by a later migration** is included without code changes. A new `WITHOUT ROWID`
  table makes the backup fail with a clear reason until it is classified.
- **The bucket is missing** (not created at deploy): the backup fails with its reason, and the
  admins are emailed.
- **Rows deleted during a backup** may be missing from it. Rows added during it may or may not
  be in it.
- **Download while pieces are being deleted by retention**: retention never deletes a backup
  started in the last 35 days, so a listed download stays whole.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The daily cron MUST start a backup after retention, and at most one backup MUST run
  at a time.
- **FR-002**: A backup MUST be a SQL file that restores into an empty D1 database with
  `wrangler d1 execute --file`. Its order is schema, data, then indexes, triggers and views.
  It defers foreign keys, and every statement is under 100 KB.
- **FR-003**: A backup MUST include every table's rows, except the data of `session`,
  `verification` and `login_attempt` and the FTS5 internal tables. It MUST include
  `d1_migrations` and record every table's row count.
- **FR-004**: A backup MUST be written in steps over the backup queue, each one idempotent, with
  retries. A step that fails for good MUST end the backup failed, with its reason.
- **FR-005**: Retention MUST keep the newest 35 backups and the first complete backup of each of
  the last 12 months. It MUST delete other backups and their pieces.
- **FR-006**: Deployment admins MUST be able to list backups, start one, and download a complete
  one as one gzip file. Everyone else MUST be refused with `FORBIDDEN`.
- **FR-007**: A failed backup MUST email the active deployment admins when email is set up.
- **FR-008**: Admin MUST warn when no backup has completed in 48 hours, and when the database is
  at 8 GB or more.
- **FR-009**: `pnpm backup:verify <file>` MUST load a backup into a local SQLite database. It
  checks integrity, foreign keys and the recorded row counts, and exits non-zero on any
  problem.
- **FR-010**: CI MUST rehearse a restore and MUST test the upgrade from the previous release.
- **FR-011**: The daily job MUST delete expired sessions, expired verification codes, and lockout
  counters whose window ended more than a day ago.

### Key Entities

- **Backup**: one run. It records:
  - status (running, complete, failed), what started it, and who;
  - start and finish times and progress;
  - pieces, bytes and rows, and each table's row count;
  - the last migration it includes;
  - its error, if it failed.

## Performance and Query Budget *(constitution Principle X)*

Defined size: a 2 GB database (about 4 million rows).

- A backup step MUST stay under 200 database queries and under 64 MB of memory. A 2 GB database
  MUST back up within 30 minutes.
- Database queries per request:

| Request | Budget |
|---|---|
| List backups (with the database size) | 3 |
| Back up now | 3 |
| Download a backup | 2 |

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Section | Deployment admins | Admin navigation, page title | "Backups" |
| Intro | Deployment admins | Backups page | "A backup of the whole database is written to R2 every day at 03:17 UTC. The last 35 days and one backup a month for a year are kept." |
| Statuses | Deployment admins | Backups list | "Running", "Complete", "Failed" |
| Columns | Deployment admins | Backups list | "Started", "Status", "Size", "Rows" |
| Start | Deployment admins | Button | "Back up now" |
| Running | Deployment admins | Button hint | "A backup is running." |
| Download | Deployment admins | Link | "Download" |
| None yet | Deployment admins | Empty state | "No backups yet. The first one runs tonight, or start one now." |
| Database size | Deployment admins | Backups page | "Database size: {size} of 10 GB" |
| Near limit | Deployment admins | Backups page | "The database is close to D1's 10 GB limit." |
| Overdue | Deployment admins | Top of every Admin page | "No backup has completed in the last 2 days. Check Admin → Backups." |
| Restore help | Deployment admins | Backups page | "To restore, follow “Restore a backup” in the self-hosting guide." |
| Failed | Deployment admins | Email (subject) | "The {appName} backup failed" |
| Failed | Deployment admins | Email (body) | "A backup started at {time} didn't finish: {reason}" and "Open Backups" |
| Audit | Deployment admins | Audit log | "{actor} started a backup", "{actor} downloaded a backup" |
| Verify | Operators | `backup:verify` output | `Backup is valid.` (CLI text, English only, not in a catalogue) |

All other wording follows `GLOSSARY.md`. New term: Backup.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every day has a complete backup, or the admins know why it doesn't.
- **SC-002**: The automated restore rehearsal brings back every table's rows exactly and passes
  on every CI run.
- **SC-003**: An operator restores a downloaded backup into a new database by following the
  docs, in under 30 minutes for the defined size.
- **SC-004**: No release ships a migration that fails on the previous release's data.
- **SC-005**: A leaked backup can't be used to sign in as anyone.

## Assumptions

- **Workers Paid plan**, with Queues, R2 and Cron Triggers (constitution I).
- **One bucket per deployment**, `ppm-backups`, created at deploy like the avatar bucket.
- **R2's own durability** is relied on for both buckets. Copying backups off Cloudflare is the
  operator's choice and is documented, not built.
- **No release tag exists yet**, so the upgrade test uses the merge-base with `main` until one
  does.
