---
description: "Task list for feature 006: notifications, inbox and My tasks"
---

# Tasks: Notifications, Inbox and My Tasks

**Input**: Design documents from `/specs/006-notifications/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R15), data-model.md,
contracts/http-api.md, contracts/live-channel.md, contracts/ui-contract.md, quickstart.md

**Tests**: required. Constitution XI makes tests part of done, including change → outbox → Queue →
consumer end to end. Within each story, write the tests first and see them fail. During
development run only the new e2e specs in Chromium; the full three-browser suite runs once in the
Polish phase.

**Organization**: grouped by user story in priority order. US1 (direct notifications), US2
(following) and US3 (inbox) are all P1 and together form the MVP.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1–US6 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 under Node 26 (MANUAL.md,
  toolchain notes); every pnpm command, workerd test and e2e run needs the sandbox off.

---

## Phase 1: Setup

**Purpose**: living contracts, platform resources, constitution and wording.

- [X] T001 [P] Copy `specs/006-notifications/contracts/http-api.md` (shapes, endpoints, changed endpoints, notes) into `specs/001-setup-signin-workspaces/contracts/http-api.md` under "Notifications and My tasks (feature 006)", and `contracts/live-channel.md` into `specs/001-setup-signin-workspaces/contracts/live-channel.md` (constitution III)
- [X] T002 [P] Queue and cron config in `apps/server/wrangler.jsonc`: producer `EVENTS` → `ppm-events`; consumer `ppm-events` with `max_batch_size: 100`, `max_batch_timeout: 0`, `max_retries: 5`, `retry_delay: 5`, `max_concurrency: 1`, `dead_letter_queue: "ppm-events-dlq"`; `triggers.crons` `["* * * * *", "17 3 * * *"]` (research R9); regenerate `worker-configuration.d.ts` with `pnpm typecheck`
- [X] T003 [P] Constitution MINOR 2.1.0 in `.specify/memory/constitution.md`: replace `TODO(RETENTION_PERIODS)` with "notifications: 30 days; delivery logs: set by feature 007", bump the version and last-amended date, and prepend a Sync Impact Report per the Governance section (research R10)
- [X] T004 [P] Add Follow, Notification, Inbox and My tasks to `GLOSSARY.md` with their stored names (`task_follow`, `notification`, …) (spec Communication)
- [X] T005 [P] Catalogue keys for every row of the spec's Communication table in `apps/web/src/i18n/en.json` under `notifications.*`, `inbox.*`, `follow.*`, `myTasks.*`, `notificationSettings.*` ("{count} times", "{others} others" and "{count} changes" with i18next plurals; no `count` on non-plural keys, see the i18n extract gotcha); regenerate types with `pnpm exec i18next-cli types`; `pnpm i18n:check` passes and `git diff` shows no extractor-made `_one`/`_other` placeholders

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: schema, the outbox drain and the fan-out every story needs.

### Shared and schema

- [X] T006 [P] `packages/shared/src/notifications.ts` (new): `NOTIFICATION_KINDS`, `NOTIFICATION_REASONS`, `NOTIFICATION_SETTING_TYPES` (data-model.md `notification.kind`, `notification_event.reason`, `notification_setting.type`), `MERGE_QUIET_MS = 300_000`, `MERGE_MAX_MS = 3_600_000`, `NOTIFICATION_RETENTION_MS` (30 days), `INBOX_PAGE_SIZE = 50`, `NOTIFICATION_EVENTS_SHOWN = 20`, `MY_TASKS_LIMIT = 1000`, `TIMELINE_THROUGH_LIMIT = 500`; export from the package index; unit tests in `packages/shared/test/notifications.test.ts`
- [X] T007 [P] Add `task.followed` and `task.unfollowed` to `CHANGE_ACTIONS` in `packages/shared/src/projects.ts`; add `NOTIFICATIONS_CHANGED { unreadCount }` and `MY_TASKS_CHANGED { workspaceId }` to `LiveMessage` in `packages/shared/src/live.ts` (contracts/live-channel.md)
- [X] T008 Migration `apps/server/migrations/0005_notifications.sql`: tables `task_follow`, `notification`, `notification_event`, `notification_setting` with every CHECK, key and index in data-model.md (`task_follow.state`, `notification.kind`, `notification.event_count`, `notification.ever_read`, `notification_event.reason`, `notification_setting.type`); `update change_event set delivered_at = created_at where delivered_at is null` (research R3); follow backfill for creators and assignees of open tasks (data-model.md "Backfill"); apply locally with `pnpm db:migrate:local` and regenerate `apps/server/src/db/types.ts` with `pnpm db:types`
- [X] T009 Migration tests in `apps/server/test/repositories/migration-0005.test.ts`: seed events with null `delivered_at` and open/done/archived tasks via the 0001–0004 migrations, apply 0005, assert every event is delivered, follows exist only for creators and assignees of open tasks, and the CHECKs reject bad kinds, reasons, states and types

### Payloads the fan-out needs (research R4)

- [X] T010 [P] Record `mentionIds` on `comment.created` and `addedMentionIds` (new mentions minus `current`) on `comment.edited` in `apps/server/src/repositories/comments.ts`; extend `apps/server/test/routes/comments*.test.ts` to assert the payloads and that the 004 budgets still hold
- [X] T011 [P] Record `assigneeIds` on `task.created` when assignees are given in `apps/server/src/repositories/tasks.ts`; test in the task-create route tests, budgets unchanged. *Already recorded by feature 005; nothing to change.*
- [X] T012 Exclude `task.followed` and `task.unfollowed` from the task timeline (`LISTED`) and project activity in `apps/server/src/repositories/timeline.ts`; ensure the web sentence-builder coverage test in `apps/web/test/` treats them as unlisted

### Outbox drain (research R1, R2, R9)

- [X] T013 [P] Jobs port `apps/server/src/ports/jobs.ts` (`wakeOutbox(env)` sending `{ kind: "drain" }` to `EVENTS`, errors logged not thrown) and `apps/server/src/http/after-commit.ts` (`afterCommit(c)` → `c.executionCtx.waitUntil(wakeOutbox(c.env))`); call it from every route that records a change event (tasks, projects, comments, follows) — one call per write path, not per statement. *Done as one middleware on `/api/workspaces/*` writes instead of per-route calls (fewer places to forget; an empty drain is cheap).*
- [X] T014 Drain tests first in `apps/server/test/jobs/outbox-drain.test.ts`: processes undelivered events oldest first in pages of 100 and marks them delivered; two concurrent drains over the same events produce each effect once (claim guard); a subscriber throwing leaves the page undelivered and rethrows so the Queue retries; an empty outbox does nothing; budgets per page are bounded (context read + one batch)
- [X] T015 `apps/server/src/jobs/outbox-drain.ts`: read a page of undelivered events, build subscriber context, run subscribers to get statements, prepend the claim `update … set delivered_at = :now where id in (…) and delivered_at is null`, guard every effect with `exists (… delivered_at = :now)` (research R2), commit with `runBatch`, then run post-commit pushes; loop until empty or 20 pages, then re-wake
- [X] T016 `queue()` and `scheduled()` handlers in `apps/server/src/index.ts`: `queue` acks the batch after one drain (retry on throw); `scheduled` on `* * * * *` wakes the drain when an undelivered event is older than 30 s, on `17 3 * * *` runs retention (T057); tests in `apps/server/test/jobs/handlers.test.ts` call both handlers directly
- [X] T017 End-to-end through the real Queue binding in `apps/server/test/jobs/queue-e2e.test.ts` (constitution XI): a comment mentioning someone, posted through the API with a real `waitUntil`, produces the notification row within 5 s, using `vi.waitFor`; plus a config test asserting the DLQ, retries and `max_batch_timeout: 0` in `wrangler.jsonc`

### Fan-out and merge (research R4, R5)

- [X] T018 [P] Fan-out rule-table tests first in `apps/server/test/notifications/fan-out.test.ts`: one case per row of research R4, plus actor excluded, non-members and deactivated excluded, setting off drops updates only, direct wins over update for the same event, multi-field `task.updated` yields one reason per field, descendant archive events notify the descendant's followers, project events and follow events produce nothing
- [X] T019 `apps/server/src/notifications/fan-out.ts`: pure `fanOut(event, ctx) → { follows, deliveries }` implementing research R4; `ctx` holds followers, unfollowed, members, deactivated and disabled settings for the page
- [X] T020 Merge tests first in `apps/server/test/repositories/notifications-merge.test.ts`: joins an open notification of the same task and kind; starts a new one after 5 quiet minutes, after 1 hour from the first event, after it was ever read, or for the other kind; two drains for the same recipient and task in a race leave one open notification with both events; `event_count` and `last_event_at` correct (data-model.md `notification.event_count`, `notification.ever_read`)
- [X] T021 Merge and follow statements in `apps/server/src/repositories/notifications.ts` and `apps/server/src/repositories/follows.ts`: the open-notification lookup for a page (one query), guarded `update`/`insert … where not exists` pairs and `notification_event` inserts (research R5), auto-follow `insert … on conflict do nothing` (data-model.md `task_follow.state`); the notifications subscriber in `apps/server/src/notifications/subscriber.ts` wires context loading, `fanOut` and these statements into the drain

**Checkpoint**: a change posted through the API produces the right notification rows; existing tests and budgets pass.

---

## Phase 3: User Story 1 – Hear when someone needs me (Priority: P1) 🎯 MVP

**Goal**: mentions, assignments and unassignments always reach the person, merged per burst.

**Independent Test**: as Ana, mention and assign Bo; as Bo, see the notifications through the API and follow the deep link to the highlighted comment (quickstart 1, 2).

- [X] T022 [P] [US1] Server tests in `apps/server/test/notifications/direct.test.ts`: mention in a new comment, mention added by an edit (once; removed mention keeps the notification), assignment at create and later, unassignment, self-mention and self-assignment produce nothing, two mentions in a minute merge ("2 times"), assign then unassign merges, a non-follower still gets them, a Viewer can be mentioned and assigned
- [X] T023 [US1] Make T022 pass in `apps/server/src/notifications/fan-out.ts` / `subscriber.ts` (fix any gaps the scenarios expose); auto-follow on mention and assignment verified in the same file
- [X] T024 [P] [US1] Sentences for direct reasons and merged direct summaries in `apps/web/src/lib/notifications.ts` (new): `describeNotification(notification, maps, t)` using the catalogue keys from T005 and the 004 builder in `apps/web/src/lib/timeline.ts` for update reasons; unit tests in `apps/web/test/notifications-sentences.test.ts` for every reason, merged forms, "via the API/MCP/a plugin", and a deleted comment

---

## Phase 4: User Story 2 – Follow tasks and keep up with them (Priority: P1) 🎯 MVP

**Goal**: automatic and manual following; followers get update notifications.

**Independent Test**: create as Bo; as Cy and Ana comment, move, change priority and due date, archive and restore; follow and unfollow as Dee (quickstart 3–6).

- [X] T025 [P] [US2] Server tests in `apps/server/test/notifications/updates.test.ts`: creator, assignee, commenter and mentioned person auto-follow; followers get comment, status, priority, due-date, archived and restored updates; title, description, parent changes and comment edits/deletes notify nobody; unfollowed people aren't re-followed by commenting but still get mentions; four changes by two people in 5 minutes merge into one "Ana and 1 other made 4 changes"; archiving a parent with followed subtasks notifies each subtask's followers once; following a parent doesn't notify about its subtasks and re-parenting keeps followers (FR-003)
- [X] T026 [P] [US2] Follow route tests in `apps/server/test/routes/follows.test.ts`: `PUT`/`DELETE /workspaces/{id}/tasks/{ref}/follow` for every role including Viewer, on archived tasks too; idempotent; records `task.followed`/`task.unfollowed` only on a state change; `NOT_FOUND` across workspaces; `following` on the task read
- [X] T027 [US2] Follow routes in `apps/server/src/routes/tasks.ts` with `@hono/zod-openapi` schemas, using `apps/server/src/repositories/follows.ts` (manual upsert per data-model.md `task_follow.state`, change event in the same batch, `afterCommit`); `following` as a correlated subquery in `TASK_SELECT` in `apps/server/src/repositories/tasks.ts` (research R11); update the OpenAPI snapshot
- [X] T028 [US2] Make T025 pass in `apps/server/src/notifications/fan-out.ts` / `subscriber.ts`
- [X] T029 [P] [US2] `apps/web/src/components/tasks/FollowButton.tsx` (new) per contracts/ui-contract.md (Bell/BellOff, `aria-pressed`, tooltip hint, optimistic with the failure toast, unfollow toast); mount it in the drawer and full-page header in the 005 task surface; `following` added to the web task type in `apps/web/src/lib/tasks.ts`; component test in `apps/web/test/follow-button.test.tsx`

---

## Phase 5: User Story 3 – Work through the inbox (Priority: P1) 🎯 MVP

**Goal**: one inbox across workspaces, grouped by task, with read states and deep links.

**Independent Test**: notifications on several tasks; open the inbox; mark read, unread, all read; unread filter; page; open a deep link (quickstart 1, 10, 12).

- [X] T030 [P] [US3] Route tests in `apps/server/test/routes/notifications.test.ts`: `GET /me/notifications` (order by `last_event_at`, `unread=1`, paging with `nextCursor`, up to 20 events plus `moreEvents`, `actorIds`, excerpt, `commentDeleted` with no text after a delete, `multipleWorkspaces`, people and column maps), unread count, read, unread (doesn't reopen merging: data-model.md `notification.ever_read`), read-all; another person's ID and a left workspace's notification are `NOT_FOUND`; membership filter hides on removal and after rejoin (research R6)
- [X] T031 [US3] Inbox reads and read-state writes in `apps/server/src/repositories/notifications.ts` (one statement for a page with JSON aggregation, research R14; membership join with `unixepoch(m."createdAt", 'subsec') * 1000`, research R6) and routes in `apps/server/src/routes/notifications.ts` (new), mounted in `apps/server/src/index.ts`; OpenAPI snapshot updated
- [X] T032 [P] [US3] Timeline `through=<sequence>` in `apps/server/src/repositories/timeline.ts` and its route (research R7, cap `TIMELINE_THROUGH_LIMIT`); tests in `apps/server/test/routes/timeline-through.test.ts` (contiguous, includes the target, cap, then `nextCursor`), budget still 4
- [X] T033 [P] [US3] Web data layer in `apps/web/src/lib/notifications.ts`: TanStack Query keys and queries for the inbox (infinite), unread count, mutations for read/unread/read-all with optimistic updates of the count and entries; client grouping by task over all loaded pages, groups ordered by newest; unit tests in `apps/web/test/notifications-grouping.test.ts`
- [X] T034 [US3] Inbox page `apps/web/src/routes/_app/inbox.tsx` with `apps/web/src/components/notifications/InboxList.tsx` and `InboxEntry.tsx` (new) per contracts/ui-contract.md: header, "Unread only" switch (URL param plus `localStorage` `ppm.inbox.unreadOnly`), "Mark all as read", group headers, entries with dot, avatars, sentence, excerpt, relative time, merged disclosure, mark read/unread button, "Load older", empty, unread-empty and retention texts; component tests in `apps/web/test/inbox.test.tsx`
- [X] T035 [US3] Bell in `apps/web/src/components/notifications/BellButton.tsx` (new), mounted in `apps/web/src/components/shell/Sidebar.tsx` per contracts/ui-contract.md (badge hidden at 0, "99+", accessible name); test in `apps/web/test/bell-button.test.tsx`
- [X] T036 [US3] Deep link and highlight: task drawer and full page read `?highlight=<changeEventId>`, request the timeline with `through`, scroll the entry into view and highlight it for 2 s (no animation under reduced motion), then drop the param with `replace`, in `apps/web/src/components/tasks/Timeline.tsx` and `apps/web/src/lib/timeline.ts`; opening an entry marks it read; tests in `apps/web/test/timeline-highlight.test.tsx`
- [X] T037 [US3] E2E `apps/web/e2e/notifications.spec.ts` (Chromium during development): Ana mentions Bo → Bo's bell shows 1 → inbox entry → task opens with the comment highlighted → count 0; mark unread, unread-only filter, mark all read; deleted-comment entry shows no text

**Checkpoint (MVP)**: US1–US3 work end to end in the browser.

---

## Phase 6: User Story 4 – See new notifications arrive (Priority: P2)

**Goal**: bell, inbox and read states stay current across tabs within 5 seconds.

**Independent Test**: two browsers as Bo, one as Ana; mention Bo, watch both bells; read in one, watch the other (quickstart 8).

- [X] T038 [P] [US4] Server tests in `apps/server/test/live/notifications-live.test.ts`: after a drain, each recipient's `UserChannel` gets `NOTIFICATIONS_CHANGED` with the right `unreadCount`; read, unread and read-all push to the caller's other sessions only; a failed push doesn't fail the drain
- [X] T039 [US4] Pushes: post-commit step of the notifications subscriber calls `pushToUser` per recipient with the new count (one count query per page for all recipients); read-state routes push with `excludeSessionId`, in `apps/server/src/notifications/subscriber.ts` and `apps/server/src/routes/notifications.ts`
- [X] T040 [US4] Client handling in `apps/web/src/lib/live.ts`: on `NOTIFICATIONS_CHANGED` set the unread-count query data and invalidate the inbox; refetch both after reconnect; tests in `apps/web/test/live-notifications.test.ts`
- [X] T041 [US4] E2E `apps/web/e2e/notifications-live.spec.ts`: two contexts as Bo and one as Ana; mention appears on both bells within 5 s without reload; mark all read in one tab clears the other

---

## Phase 7: User Story 5 – See my work in one place (Priority: P2)

**Goal**: a workspace's open tasks assigned to me, grouped by project and ordered by due date and priority.

**Independent Test**: assign Bo tasks and subtasks across projects with mixed due dates, priorities, done, cancelled and archived ones; open My tasks (quickstart 11).

- [X] T042 [P] [US5] Route tests in `apps/server/test/routes/my-tasks.test.ts`: only open tasks per FR-025 (status categories, archived task, archived project), subtasks with ancestors, ordering per FR-026 (overdue first, no date last, Urgent to None, then number), at most `MY_TASKS_LIMIT`, other workspaces excluded, Viewer allowed
- [X] T043 [US5] `apps/server/src/repositories/my-tasks.ts` (new, research R13) and `GET /workspaces/{id}/my-tasks` in `apps/server/src/routes/tasks.ts`; OpenAPI snapshot updated
- [X] T044 [US5] `MY_TASKS_CHANGED` pushes from the notifications subscriber to current and removed assignees (actor included) for status, assignee, priority, due-date and archive events, in `apps/server/src/notifications/subscriber.ts`; test in `apps/server/test/live/notifications-live.test.ts`
- [X] T045 [US5] Page `apps/web/src/routes/_app/workspace/$id/my-tasks.tsx` with `apps/web/src/components/tasks/MyTasksList.tsx` (new) reusing the 005 list row, overdue marking and accessible name, empty state; sidebar link in `apps/web/src/components/shell/Sidebar.tsx`; data in `apps/web/src/lib/my-tasks.ts` (new), invalidated on `MY_TASKS_CHANGED` in `apps/web/src/lib/live.ts`; tests in `apps/web/test/my-tasks.test.tsx`
- [X] T046 [US5] E2E `apps/web/e2e/my-tasks.spec.ts`: ordering, exclusions, row opens the task, live update when a task moves to Done

---

## Phase 8: User Story 6 – Choose what I hear about (Priority: P3)

**Goal**: per-type on/off for update notifications; mentions and assignments always on.

**Independent Test**: turn each type off and check only it stops; mentions and assignments can't be turned off (spec US6).

- [X] T047 [P] [US6] Route tests in `apps/server/test/routes/notification-settings.test.ts`: defaults all on; `PUT` partial updates; `mention`/`assigned` refused with `details.reason = "alwaysOn"`; only the caller's settings; fan-out honours each type (data-model.md `notification_setting.type`)
- [X] T048 [US6] Settings in `apps/server/src/repositories/notifications.ts` and `GET`/`PUT /me/notification-settings` in `apps/server/src/routes/notifications.ts`; fan-out context reads the page's disabled types
- [X] T049 [US6] `apps/web/src/components/notifications/NotificationSettings.tsx` (new) as a `SettingsSection` on `apps/web/src/routes/_app/profile.tsx` per contracts/ui-contract.md (Base UI `Switch`, "Always on" rows, optimistic with toast); tests in `apps/web/test/notification-settings.test.tsx`; e2e case in `apps/web/e2e/notifications.spec.ts`: status changes off → moving a followed task notifies nothing, a comment still does

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T050 [P] Isolation matrix in `apps/server/test/isolation/`: every new endpoint (inbox, count, read, unread, read-all, settings, follow, my-tasks) refuses or hides another person's and another workspace's data; notification IDs from elsewhere return `NOT_FOUND` (SC-006)
- [X] T051 [P] Budget tests in `apps/server/test/budgets/notifications.test.ts` *(written next to each route's tests instead: notifications, settings, follows, my-tasks, timeline-through)* for every endpoint in contracts/http-api.md, and re-run the 003/004 write budgets with `afterCommit` active (SC-005); `test/budgets/coverage.test.ts` passes
- [X] T052 [P] Performance at the spec's size in `apps/server/test/bench/` or `apps/web/e2e/perf-notifications.spec.ts` (Chromium only, as the other perf specs): 5,000 notifications, inbox first page and count within 1 s; 1,000 assigned tasks, My tasks within 1 s; a comment on a task with 50 followers keeps its 004 response time (SC-004, SC-005)
- [X] T053 [P] Accessibility: add inbox, My tasks and the notification settings section to `apps/web/e2e/a11y.spec.ts` in both themes (SC-008); keyboard-only e2e (bell → inbox → entry → mark unread → task) in `apps/web/e2e/keyboard.spec.ts`
- [X] T054 [P] Deployment docs: `docs/self-hosting.md` gains "Create the queues" (`wrangler queues create ppm-events` and `ppm-events-dlq`) before deploy, the cron triggers and the 30-day retention; `MANUAL.md` gains the local `__scheduled` commands from quickstart.md
- [X] T055 Retention job `apps/server/src/jobs/retention.ts` (research R10): delete notifications with `last_event_at` older than `NOTIFICATION_RETENTION_MS` with their events, in chunks of 500, at most 50 chunks; delete `task_follow` rows of non-members; tests in `apps/server/test/jobs/retention.test.ts` (boundary at 30 days, read and unread alike, chunking stops)
- [X] T056 Plugin-reference notes: document `task.followed`, `task.unfollowed` and the new payload fields in the event-catalogue section of `specs/001-setup-signin-workspaces/contracts/http-api.md` (constitution V). *The event catalogue lives in each feature's data-model.md (as 004's does); documented in `specs/006-notifications/data-model.md` "Changed".*
- [X] T057 Wire `retention` into the `17 3 * * *` branch of `scheduled()` in `apps/server/src/index.ts` and assert it in `apps/server/test/jobs/handlers.test.ts`
- [X] T058 Full gates: `pnpm check`, `pnpm typecheck`, `pnpm build`, `pnpm openapi:check`, `pnpm i18n:check`, `pnpm test`, then the full `pnpm test:e2e` in three browsers; fix failures
- [X] T059 Reviewers: group the changed files by reviewer (per the owner's CLAUDE.md), run them in parallel with each file's diff and the requirements it touches, fix real issues and list skipped ones
- [X] T060 Walk through quickstart.md scenarios 1–13 that automation doesn't already cover; record results

---

## Dependencies & Execution Order

- **Setup (T001–T005)**: no dependencies; all [P].
- **Foundational (T006–T021)**: T006–T007 first; T008 → T009; T010–T012 after T007; T013 → T014 → T015 → T016 → T017; T018 → T019; T020 → T021 (needs T008, T015, T019). Blocks every story.
- **US1 (T022–T024)**, **US2 (T025–T029)**: after Foundational; independent of each other.
- **US3 (T030–T037)**: after Foundational; its e2e (T037) needs US1's direct notifications.
- **US4 (T038–T041)**: after US3 (bell and inbox exist).
- **US5 (T042–T046)**: after Foundational; T044 needs T021; otherwise independent of US1–US4.
- **US6 (T047–T049)**: after Foundational; T049's e2e needs US2 and US3.
- **Polish (T050–T060)**: after the stories it covers; T055 → T057; T058 → T059 → T060.

## Parallel Examples

- Setup: T001, T002, T003, T004, T005 together.
- Foundational: T006 with T007; then T010, T011, T013 and T018 together.
- US2: T025, T026 and T029 together, then T027 and T028.
- US3: T030, T032 and T033 together, then T031, T034–T036, T037.
- Polish: T050–T054 together.

## Implementation Strategy

1. **MVP:** Setup, Foundational, US1, US2, US3. Stop and validate: a mention reaches the bell
   and the inbox opens the highlighted comment.
2. **Increment:** US4 (live), then US5 (My tasks), then US6 (settings).
3. **Commits:** one commit per phase group, as in 005 (`feat(006): …`, `test(006): …`).
4. **Before Done:** T058–T060 with the full three-browser e2e suite.
