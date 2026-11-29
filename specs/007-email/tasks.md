---
description: "Task list for feature 007: email digests"
---

# Tasks: Email Digests

**Input**: Design documents from `/specs/007-email/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R14), provider-notes.md, data-model.md,
contracts/http-api.md, contracts/ui-contract.md, quickstart.md

**Tests**: required. Constitution XI makes tests part of done, including cron → scan → queue →
send end to end. Within each story, write the tests first and see them fail. During development
run only the new e2e specs in Chromium; the full three-browser suite runs once in the Polish phase.

**Organization**: grouped by user story in priority order. US2 (email setup) and US1 (digests) are
both P1 and together form the MVP; US2 comes first because no digest can be sent without it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1–US5 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 under Node 26 (MANUAL.md,
  toolchain notes); every pnpm command, workerd test and e2e run needs the sandbox off.

---

## Phase 1: Setup

**Purpose**: living contracts, platform resources, constitution and wording.

- [X] T001 [P] Copy `specs/007-email/contracts/http-api.md` (shapes, endpoints, notes) into `specs/001-setup-signin-workspaces/contracts/http-api.md` under "Email digests (feature 007)" (constitution III), so `test/budgets/coverage.test.ts` asks for each new endpoint's budget test
- [X] T002 [P] Queue config in `apps/server/wrangler.jsonc`: producer `EMAIL_QUEUE` → `ppm-email`; consumer `ppm-email` with `max_batch_size: 10`, `max_retries: 5`, `max_concurrency: 2`, `dead_letter_queue: "ppm-email-dlq"` (research R5); plain var `EMAIL_API_BASE_URL` documented as dev/e2e only (R1); declare `EMAIL_QUEUE` and `EMAIL_API_BASE_URL` in `apps/server/src/env.ts` (and `test/env.test.ts`); regenerate `worker-configuration.d.ts` with `pnpm typecheck`; extend the wrangler config test in `apps/server/test/jobs/queue-e2e.test.ts` to assert the new queue and DLQ
- [X] T003 [P] Constitution MINOR 2.2.0 in `.specify/memory/constitution.md`: XIII "Retention" says delivery logs are kept for 30 days, replacing "set by feature 007"; bump version and last-amended date; prepend a Sync Impact Report (research R12)
- [X] T004 [P] Add Digest, Email setup and Delivery log to `GLOSSARY.md` with their stored names (`digestFrequency`, `email_setup`, `email_delivery`) (spec Communication)

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: constants, schedule math, schema, shared sentences, the email port and its adapters.

### Shared

- [X] T005 [P] `packages/shared/src/email.ts` (new): `EMAIL_PROVIDERS`, `DIGEST_FREQUENCIES`, `EMAIL_SETTING_TYPES`, `DIGEST_HOUR`, `DIGEST_WEEKDAY`, `DIGEST_MAX_ENTRIES`, `DIGEST_LAG_MS`, `EMAIL_MAX_ATTEMPTS`, `EMAIL_RETRY_DELAYS_S`, `DELIVERY_RETENTION_MS`, `DELIVERY_PAGE_SIZE` (data-model.md "Shared constants"; values for data-model.md `email_setup.provider`, `user.digestFrequency`, `notification_email_setting.type`), the reason → email type map (research R7), and the limits for data-model.md `email_setup.from_name`, `email_setup.from_address`, `email_setup.message_stream`, `email_setup.app_url`, `user.timeZone`, `email_delivery.error`; export from the package index; tests in `packages/shared/test/email.test.ts`
- [X] T006 [P] Schedule tests first in `packages/shared/test/digest-schedule.test.ts`: daily and weekly next 08:00 in UTC, Europe/Bucharest, America/New_York, Australia/Sydney, Asia/Kolkata (30-minute offset); spring-forward and fall-back days give exactly one 08:00; a nonexistent local 08:00 moves forward, a repeated one takes the first; `after` exactly at 08:00 gives the next one; null time zone means UTC; `periodKey` and `periodFor` (research R3, R4)
- [X] T007 `packages/shared/src/digest-schedule.ts` (new): `nextDigestDue(frequency, timeZone, after)`, `periodFor(frequency, dueAt)` and `periodKey(frequency, dueAt, timeZone)` with `Intl.DateTimeFormat` offsets (research R3), about 40 lines, no dependency
- [X] T008 Move the sentence builders (`sentencesFor`, `viaFor`, `excerptText`, `eventSentence`, `describeNotification` and their helpers) from `apps/web/src/lib/timeline.ts` and `apps/web/src/lib/notifications.ts` into `packages/shared/src/sentences.ts`, typed with a minimal `Translate` (research R8); the web files re-export them unchanged; 004–006 web tests pass untouched

### Schema

- [X] T009 Migration `apps/server/migrations/0006_email.sql`: tables `email_setup`, `notification_email_setting`, `email_delivery` with every CHECK, key and index in data-model.md (`email_setup.id`, `email_setup.provider`, `email_setup.api_key_enc`, `email_setup.enabled` with the enable-after-test CHECK, `email_setup.app_url` not null, `notification_email_setting.type`, `email_delivery.kind`, `email_delivery.status`, `email_delivery.attempts`, the unique `(user_id, period_key)` where `kind = 'digest'`); `user` columns `digestFrequency`, `timeZone`, `digestDueAt` with the partial index (data-model.md `user.digestFrequency`, `user.timeZone`, `user.digestDueAt`); the `audit_log_entry` rebuild with `email.*` actions and target type `email` under `PRAGMA defer_foreign_keys = on` (research R13), copying the current CHECK lists from the local DB's `sqlite_master` so every action added through 006 survives; apply with `pnpm db:migrate:local`; regenerate `apps/server/src/db/types.ts` with `pnpm db:types`
- [X] T010 Migration tests in `apps/server/test/repositories/migration-0006.test.ts`: audit rows and indexes survive the rebuild with counts equal; new actions accepted, unknown ones refused; `enabled = 1` refused without a passing test newer than `credentials_updated_at`; second `email_setup` row refused; duplicate digest per `(user_id, period_key)` refused, tests not; existing users get `daily` and null `timeZone`/`digestDueAt`; CHECK lists equal the shared constants (as 002 does for appearance)

### Email port and adapters (research R1, R6)

- [X] T011 [P] Extend `apps/server/src/ports/email.ts`: `EmailMessage` gains `headers` and `idempotencyKey`; `EmailSender.send` returns `{ messageId }`; typed `EmailSendError { permanent, reason, retryAfterS? }`; `emailSenderFor(setup, secretsKey, baseUrl?)`; keep `setEmailSender` for tests and the existing invitation path. *Done as a separate `ProviderSender` (`OutboundEmail` → `{ messageId }`) beside the unchanged `EmailSender`, so account emails stay "not configured" (spec Clarifications); `setProviderSender` for tests.*
- [X] T012 [P] Move `escapeHtml` from `apps/server/src/email/invitation.ts` into `apps/server/src/email/html.ts` (new) and import it back (research R9)
- [X] T013 Adapter tests first in `apps/server/test/email/adapters.test.ts` with `fetchMock` fixtures from provider-notes.md: Resend and Postmark success (message ID), each permanent error (400/401/403/422, Postmark codes 10, 300, 406), each temporary one (timeout, 429 with and without `Retry-After`, 5xx, Resend quota 429s with the longest delay), Resend `Idempotency-Key` sent, Postmark `MessageStream` sent, `EMAIL_API_BASE_URL` override, and no key, address or body in captured console output (FR-034)
- [X] T014 `apps/server/src/email/resend.ts` and `apps/server/src/email/postmark.ts` (new): one `fetch` and an error map each (research R1)
- [X] T015 [P] Server catalogue keys `email.digest.*`, `email.test.*` in `apps/server/src/i18n/en.json` for every email row of the spec's Communication table (subjects with i18next plurals); web catalogue keys in `apps/web/src/i18n/en.json` under `adminEmail.*`, `digest.*`, `unsubscribe.*` and `notificationSettings.*` additions for every screen row; regenerate web types with `pnpm exec i18next-cli types`; `pnpm i18n:check` passes and `git diff` shows no extractor-made `_one`/`_other` placeholders (i18n extract gotcha). *Added with each story's code instead, so every key lands with its first use.*

**Checkpoint**: shared tests, migration tests and adapter tests pass; existing suites unchanged.

---

## Phase 3: User Story 2 – Set up email for the deployment (Priority: P1) 🎯 MVP

**Goal**: a deployment admin configures Resend or Postmark, sends a test, and turns email on.

**Independent Test**: configure a provider with a test key, send the test email, enable, and check
that digest settings become available (spec US2).

- [X] T016 [P] [US2] Route tests first in `apps/server/test/routes/admin-email.test.ts`: `GET` when not set up; `PUT` first save requires `apiKey`, later saves keep it; key never in any answer (FR-002); `appUrl` validation; changing provider, key or From address sets `testNeeded` and turns email off in the same write; `test` sends to the acting admin's address, logs a `test` delivery, answers `ok: false` with the provider's reason on refusal; `enable` without a passing test → 409 `EMAIL_TEST_NEEDED`; `disable`; audit entries for every write without the key (FR-006); workspace admins and members get `FORBIDDEN` (FR-007); budgets 3/4/4/4/4 per contracts/http-api.md
- [X] T017 [US2] `apps/server/src/repositories/email-setup.ts` (new): read, save (encrypting with `ports/secrets.ts`, setting `credentials_updated_at` per data-model.md `email_setup.credentials_updated_at`), record test result, enable/disable, `recentFailures` and `lastRunAt` for the `EmailSetup` shape
- [X] T018 [US2] `apps/server/src/routes/admin/email.ts` (new): the five setup endpoints in contracts/http-api.md behind the deployment-admin guard; register in `apps/server/src/index.ts`; OpenAPI snapshot updated with `pnpm openapi:check`
- [X] T019 [P] [US2] Web query helpers in `apps/web/src/lib/email.ts` (new) for the setup endpoints
- [X] T020 [US2] `apps/web/src/routes/_app/admin/email.tsx` (new) per contracts/ui-contract.md "Admin → Email" (status line, form with the deployment address prefilled from `window.location.origin`, test button and `role="status"` result, Turn on/off with the test-first hint); "Email" entry after "Sign-in" in the Admin navigation; tests in `apps/web/test/admin-email.test.tsx` for not set up, saved key, test ok/failed, test needed

**Checkpoint**: Admin → Email works end to end against `fetchMock`.

---

## Phase 4: User Story 1 – Catch up on what I missed by email (Priority: P1) 🎯 MVP

**Goal**: at 08:00 local time each person gets one digest of their unread notifications.

**Independent Test**: with email set up, give Bo unread notifications, move the clock to 08:00 in
his time zone, and check the email and its links (spec US1).

- [X] T021 [P] [US1] Digest query tests first in `apps/server/test/repositories/digests.test.ts`: period bounds `[start, end)`, unread only, removed workspaces excluded (006 `visible`), email-off types excluded via the reason map, two workspaces grouped, newest first, 50 plus the count of the rest, deleted comment, no change to read state (FR-015–FR-018, FR-021), at most 3 queries
- [X] T022 [US1] `apps/server/src/repositories/digests.ts` (new) reusing 006's inbox query pieces (research R7) and `apps/server/src/repositories/digest-settings.ts` (new) for the due scan reads and `digestDueAt` updates (data-model.md `user.digestDueAt`)
- [X] T023 [P] [US1] Rendering tests first in `apps/server/test/email/digest.test.ts`: subject wording and plurals, text and HTML parts carry the same entries, workspace and "{ref} {title}" headings, absolute deep links with `highlight` and `through`, "And N more" link, footer and unsubscribe link, HTML escaped, no images; a digest entry's sentence equals the inbox's for the same notification (R8 risk); every key the shared builders use exists in the web catalogue
- [X] T024 [US1] `apps/server/src/email/digest.ts` (new): text and HTML parts with inline styles (research R9); the server i18next instance loading `apps/web/src/i18n/en.json` plus `email.digest.*` (R8)
- [X] T025 [US1] Scan and send tests first in `apps/server/test/jobs/digests.test.ts`: scan claims due people (pending row + advanced `digestDueAt` in one batch), null `digestDueAt` is computed without sending, two concurrent scans send once (FR-022), more than 100 due re-enqueues a scan, email off advances due times and claims nothing, sets `last_run_at`; deactivated and no-workspace people skipped (FR-023); send: empty digest deletes the row and sends nothing (FR-019), email turned off deletes the row, success marks `sent` with the message ID, permanent error → `failed` at once (FR-029), temporary → `attempts + 1`, reason stored, `retry` with `EMAIL_RETRY_DELAYS_S` or `Retry-After`, 5th failure → `failed` (FR-028); setup read at send time; a `send` for a row already `sent` or `failed` does nothing (at-least-once delivery, FR-022); one message throwing doesn't retry the rest of the batch
- [X] T026 [US1] `apps/server/src/jobs/digests.ts` (new): `scanDigests` and `sendDigest` per research R4, R5; the unsubscribe headers come from T034, so build them through a function stubbed until then
- [X] T027 [US1] Wire in `apps/server/src/jobs/handlers.ts`: branch `queue()` on `batch.queue`; route `ppm-email` batches to the digest handlers with a try/catch per message (ack or retry each, never throw the batch); 006's `ppm-events` path unchanged; enqueue `{ kind: "scan" }` on the `* * * * *` cron when `controller.scheduledTime`'s minute is a multiple of 5; tests in `apps/server/test/jobs/handlers.test.ts`
- [X] T028 [US1] End to end through the real Queue binding in `apps/server/test/jobs/email-queue-e2e.test.ts` (constitution XI): a scheduled run at Bo's 08:00 produces a sent delivery and one provider call with his unread notification, using `vi.waitFor`

**Checkpoint**: MVP — set up email, and digests go out at 08:00.

---

## Phase 5: User Story 3 – Choose how often and about what (Priority: P2)

**Goal**: frequency, time zone and per-type email choices.

**Independent Test**: change frequency, time zone and email types, then check which digests are
sent and what they contain (spec US3).

- [X] T029 [P] [US3] Route tests first in `apps/server/test/routes/digest-settings.test.ts`: `GET`/`PUT /api/me/digest` defaults, frequency and time-zone saves recompute `digestDueAt` in the same write, invalid time zone → `VALIDATION_FAILED`, `nextDigestAt` null when off or email isn't on, `emailAvailable`; budget 3; extend `apps/server/test/routes/notification-settings.test.ts` for the `email` object (mentions and assignments switchable for email), budget still 3
- [X] T030 [US3] `GET`/`PUT /api/me/digest` in `apps/server/src/routes/me.ts` and email settings in `apps/server/src/repositories/notifications.ts` and `apps/server/src/routes/notifications.ts` (data-model.md `notification_email_setting.type`, research R11)
- [X] T031 [US3] Profile → Email digest section in `apps/web/src/routes/_app/profile.tsx` (or a component under `apps/web/src/components/notifications/`) per contracts/ui-contract.md: radio group, next-digest line, time-zone select, not-set-up explanation with the group disabled, optimistic save with the error toast; the email column in `apps/web/src/components/notifications/NotificationSettings.tsx` ("Off in the app" disabled state, hidden when email isn't on); tests in `apps/web/test/digest-settings.test.tsx` and `apps/web/test/notification-settings.test.tsx`
- [X] T032 [US3] First-load time zone: when the signed-in person's `timeZone` is null, save `Intl.DateTimeFormat().resolvedOptions().timeZone` once, silently, in the app shell (`apps/web/src/components/shell/` or `apps/web/src/routes/_app.tsx`); `GET /api/me` exposes `timeZone`; test in `apps/web/test/`. *The frequency and time zone now arrive with the session (better-auth `additionalFields`), which keeps `PUT /me/digest` within its 3-query budget; a time-zone change looks back 24 h so the day's digest isn't skipped, and the unique period key stops a second one.*

---

## Phase 6: User Story 4 – Unsubscribe in one click (Priority: P2)

**Goal**: RFC 8058 header and a body link that turn digests off without signing in.

**Independent Test**: use the header action and the body link without signing in and check the
setting changed (spec US4).

- [X] T033 [P] [US4] Tests first in `apps/server/test/lib/unsubscribe-token.test.ts` (valid, tampered signature, other user's ID with this signature, malformed) and `apps/server/test/routes/unsubscribe.test.ts`: `GET` checks only, `POST` with `List-Unsubscribe=One-Click` or empty sets `digestFrequency = 'off'` and `digestDueAt = null` (data-model.md "Unsubscribe"), works without a session and with a foreign `Origin` (CSRF exempt), tampered → 404, an old token still works after digests were turned back on, never names the person, rate limited; budgets 1/2
- [X] T034 [US4] `apps/server/src/lib/unsubscribe-token.ts` (new, HKDF from `AUTH_SECRET`, HMAC-SHA256, constant-time check, research R10) and `apps/server/src/routes/unsubscribe.ts` (new); CSRF exemption and sign-in rate limiter for `/api/unsubscribe/*` in `apps/server/src/index.ts`; `List-Unsubscribe` and `List-Unsubscribe-Post` headers and the body link in `apps/server/src/jobs/digests.ts`, asserted in `apps/server/test/jobs/digests.test.ts`
- [X] T035 [US4] `apps/web/src/routes/unsubscribe/$token.tsx` (new) outside the app shell per contracts/ui-contract.md (question, one button, confirmation with the profile link, invalid-link message with the sign-in link); tests in `apps/web/test/unsubscribe.test.tsx`

---

## Phase 7: User Story 5 – See what was sent and what failed (Priority: P3)

**Goal**: the delivery log in Admin → Email, kept 30 days.

**Independent Test**: send digests with a provider that accepts some and refuses others, then read
the log (spec US5).

- [X] T036 [P] [US5] Tests first in `apps/server/test/routes/admin-email-deliveries.test.ts` (newest first, status filter, cursor paging at `DELIVERY_PAGE_SIZE`, deployment admins only, budget 3) and retention cases in `apps/server/test/jobs/retention.test.ts` (rows older than 30 days deleted in chunks, boundary kept) (FR-030–FR-032). *Retention cases live in the same deliveries test file; built with US2 since the Admin page shows the log.*
- [X] T037 [US5] `apps/server/src/repositories/deliveries.ts` (new) and `GET /api/admin/email/deliveries` in `apps/server/src/routes/admin/email.ts`; delivery retention in `apps/server/src/jobs/retention.ts` on the `17 3 * * *` run (data-model.md "Retention")
- [X] T038 [US5] Delivery log table on `apps/web/src/routes/_app/admin/email.tsx` per contracts/ui-contract.md (caption, filter, Load more, retention footer, empty state, recent-failures notice); tests in `apps/web/test/admin-email.test.tsx`

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T039 [P] Isolation matrix in `apps/server/test/isolation/`: every new endpoint refuses non-deployment-admins (setup, test, enable, disable, deliveries) and scopes digest and notification settings to the caller; no answer anywhere contains the API key (SC-006)
- [X] T040 [P] Scale test in `apps/server/test/bench/digests.test.ts`: 5,000 people due at the same 08:00 are claimed and enqueued in bounded scans; one digest over 5,000 notifications stays within 3 queries (spec Performance)
- [X] T041 E2E in `apps/web/e2e/email.spec.ts` with the fake provider `apps/web/e2e/fake-email.ts` (Node `http`, Resend's `POST /emails`, captured messages readable by the test) started from `apps/web/playwright.config.ts` with `EMAIL_API_BASE_URL` (research R14): set up email in Admin, test, enable; make Bo due and force a scan through a test-only seam gated like `routes/auth-test-callback.ts` (sets `digestDueAt` in the past and runs the scan); *done without an app seam: the spec sets `digestDueAt` with the existing e2e SQL helper and triggers the cron through wrangler's `/cdn-cgi/handler/scheduled?time=<ms>` (`--test-scheduled`);* read the captured digest; follow an entry link **signed out** and check sign-in keeps `highlight`/`through` (FR-017, SC-002) to the highlighted comment; unsubscribe via the body link page; one-click POST via the header URL
- [X] T042 [P] Accessibility: Admin → Email, the digest section and the unsubscribe page in `apps/web/e2e/a11y.spec.ts` in both themes; keyboard-only flows (Admin → Email setup and test; profile digest choice) in `apps/web/e2e/keyboard.spec.ts` (SC-008)
- [X] T043 [P] Docs: `docs/self-hosting.md` "Create the queues" adds `ppm-email` and `ppm-email-dlq`, provider setup and From-address verification, the 30-day log retention; `.github/workflows/deploy.yml` creates the queues before deploy (idempotently); `MANUAL.md` gains the fake-provider and manual-scan commands from quickstart.md
- [X] T044 Full gates: `pnpm check`, `pnpm typecheck`, `pnpm build`, `pnpm openapi:check`, `pnpm i18n:check`, `pnpm test`, then the full `pnpm test:e2e` in three browsers; fix failures. *Chromium and Firefox fully green. WebKit: the hang cascade was a 001 auth-cache bug (fixed in `56f00f0`); the remaining WebKit failures change from run to run in untouched 004–005 specs (live comments, new-task menu, same-origin) and pass when rerun (2× each).*
- [X] T045 Reviewers: group the changed files by reviewer (per the owner's CLAUDE.md), run them in parallel with each file's diff and the requirements it touches, fix real issues and list skipped ones
- [X] T046 Walk through quickstart.md scenarios 1–13 that automation doesn't already cover; record results. *All 13 are automated: 1, 3, 5, 9, 10 in `e2e/email.spec.ts`; 2, 4, 6–8, 11–13 in the workerd tests.*

---

## Dependencies & Execution Order

- **Setup (T001–T004)**: no dependencies; all [P].
- **Foundational (T005–T015)**: T005 first; T006 → T007; T008 independent; T009 → T010 (needs T005); T011, T012 → T013 → T014; T015 any time. Blocks every story.
- **US2 (T016–T020)**: after Foundational. T016 → T017 → T018; T019 → T020.
- **US1 (T021–T028)**: after Foundational and T017 (setup read at send time). T021 → T022; T023 → T024 (needs T008); T025 → T026 (needs T022, T024) → T027 → T028.
- **US3 (T029–T032)**: after Foundational; T030 needs T007; independent of US1 except that its due-time effects are checked in T025.
- **US4 (T033–T035)**: after US1 (headers go into the digest send).
- **US5 (T036–T038)**: after US2 (page) and US1 (deliveries exist).
- **Polish (T039–T046)**: after the stories it covers; T044 → T045 → T046.

## Parallel Examples

- Setup: T001–T004 together.
- Foundational: T005, T008, T011, T012 together; then T006 with T009.
- US2: T016 with T019.
- US1: T021, T023 and T025 together (tests), then implementations.
- Polish: T039, T040, T042, T043 together.

## Implementation Strategy

1. **MVP:** Setup, Foundational, US2, US1. Stop and validate: Admin sets up the fake provider and
   Bo's 08:00 digest arrives with working links.
2. **Increment:** US3 (choices), US4 (unsubscribe), US5 (delivery log).
3. **Commits:** one commit per phase, as in 006 (`feat(007): …`, `test(007): …`).
4. **Before Done:** T044–T046 with the full three-browser e2e suite.
