---
description: "Task list for feature 015: operations and backups"
---

# Tasks: Operations and Backups

**Input**: plan.md, spec.md, research.md (R1–R9), data-model.md, contracts/http-api.md.

**Tests:** required (constitution XI), unit and integration only (owner, 2026-11-30). Every
endpoint gets an `expectBudget` test. New routes go into the scope map, the isolation matrix and
the living contract. New audit actions go into the completeness test.

## Phase 1: Setup

- [x] T001 [P] Add the `BACKUPS` R2 bucket and the `BACKUP_QUEUE` producer and consumer
  (`ppm-backups`, DLQ) to `wrangler.jsonc`. Regenerate the worker types. Add the bucket and
  queue to `deploy.yml`. Add Backup to the glossary and the contract section.

## Phase 2: Foundational

- [x] T002 Migration `0012_backups.sql` (data-model.md), the codegen overrides, `db:types`,
  `AUDIT_ACTIONS`, a migration test and the 0009 test list. Add `BACKUP_RUNNING` to the
  shared errors and catalogues. Add the shared constants: retention counts, sizes and limits.
- [x] T003 [P] `lib/sql-dump.ts` (R2) with unit tests: literals (null, numbers, quotes,
  newlines, blobs), insert with and without `rowid`, staging for long rows (every line under
  100 KB, multi-byte), plan order from foreign keys, exclusions, header and trailer.
- [x] T004 [P] `BackupStore` port over R2 (put with length, get stream, delete many).

## Phase 3: US1 Daily backups (P1) 🎯 MVP

- [x] T005 [US1] `repositories/backups.ts`: start (one running), load, the schema and table reads,
  pages, the conditional advance, complete and fail, list, retention candidates.
- [x] T006 [US1] `jobs/backups.ts`: the step runner (R3), the queue wiring with retries and the
  last-attempt failure, the failure email, the daily cron start, the stalled-backup sweep and
  retention (R5). Tests: a full backup, idempotent redelivery, one at a time, failure and email,
  retention keep sets, stalled backups.

## Phase 4: US2 Restore rehearsal (P1)

- [x] T007 [US2] The workerd rehearsal test (R7).
- [x] T008 [US2] `scripts/backup-verify.ts` (`pnpm backup:verify`) with a test on a generated
  file.

## Phase 5: US3 Admin → Backups (P2)

- [x] T009 [US3] Routes: list, back up now, download (R4, R6), with audit, budgets, roles,
  scope map and matrix.
- [x] T010 [US3] Web: the Admin → Backups page, the navigation entry and the overdue warning on
  Admin home. i18n and jsdom tests.

## Phase 6: US4 Upgrade test (P2)

- [x] T011 [US4] `scripts/upgrade-test.ts`, `scripts/upgrade-seed.sql`, `pnpm upgrade:test`, and
  the real CI job.

## Phase 7: US5 Housekeeping (P3)

- [x] T012 [US5] Daily deletion of expired sessions, verification codes and old lockout
  counters, with tests.

## Phase 8: Polish

- [x] T013 Docs: self-hosting (Backups, Restore a backup, drill, bucket and queue), MANUAL
  (`backup:verify`, `upgrade:test`), Retention.
- [ ] T014 Full gates, reviewers, and the decisions recorded in the spec.
