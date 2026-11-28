---
description: "Task list for feature 004: comments and activity"
---

# Tasks: Comments and Activity

**Input**: Design documents from `/specs/004-comments-activity/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/http-api.md,
contracts/live-channel.md, contracts/ui-contract.md, quickstart.md

**Tests**: required. Constitution XI makes tests part of done, and the spec's success criteria are
verified by automated tests. Within each story, write the tests first and see them fail.

**Organization**: grouped by user story in priority order. US1 (comments) and US2 (the task
timeline) are both P1 and together form the MVP.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1–US5 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 (MANUAL.md); workerd tests
  and e2e need the sandbox off.

---

## Phase 1: Setup

**Purpose**: the living contracts and glossary terms. No new dependencies (plan).

- [X] T001 Copy the sections of `specs/004-comments-activity/contracts/http-api.md` (error codes, shapes, endpoints) into `specs/001-setup-signin-workspaces/contracts/http-api.md` in its row format, and the message table of `contracts/live-channel.md` into the Project hub messages of `specs/001-setup-signin-workspaces/contracts/live-channel.md` (constitution III). `test/budgets/coverage.test.ts` then fails until each new endpoint has a budget test; that's intended
- [X] T002 [P] Add Comment, Mention, Timeline and Activity (of a project) to `GLOSSARY.md` (spec Communication, constitution XIII)

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: shared rules, schema, error codes, catalogue, and the better change records every
story reads.

- [X] T003 [P] Shared comment rules in `packages/shared/src/comments.ts`, exported from `packages/shared/src/index.ts`: `MAX_COMMENT_LENGTH`, `commentBodySchema` (data-model.md `comment.body`, with the `empty` and `tooLong` reasons of research R12), `MENTION_PATTERN` and `parseMentions` (research R6), `TIMELINE_PAGE_SIZE`; tests in `packages/shared/test/comments.test.ts` (trimming, the 10,000 limit, duplicate mentions counted once, malformed tokens ignored, IDs limited to `newId()`'s alphabet)
- [X] T004 [P] Add `comment.created`, `comment.edited` and `comment.deleted` to `CHANGE_ACTIONS` in `packages/shared/src/projects.ts`, and the `COMMENT_CREATED`, `COMMENT_UPDATED` and `COMMENT_DELETED` hub messages to `ProjectLiveMessage` in `packages/shared/src/live.ts` (contracts/live-channel.md)
- [X] T005 [P] Error codes `TASK_ARCHIVED` (409) and `COMMENT_DELETED` (409) in `packages/shared/src/errors.ts`, with sentences in `apps/server/src/i18n/en.json` (research R12, spec Communication)
- [X] T006 Migration `apps/server/migrations/0004_comments.sql`:
  - table `comment` (data-model.md `comment.id`, `comment.workspace_id`, `comment.project_id`, `comment.task_id`, `comment.author_id`, `comment.body`, `comment.created_at`, `comment.edited_at`, `comment.deleted_at`, `comment.deleted_by`, and the body/deleted `CHECK`) with `comment_task_idx`;
  - table `comment_mention` (data-model.md `comment_mention.comment_id`, `comment_mention.user_id`, `comment_mention.workspace_id`, primary key) with `comment_mention_user_idx`;
  - column `task.comment_count` (data-model.md `task.comment_count`);
  - index `change_event_project_idx` (data-model.md `change_event`).

  Apply it locally (`pnpm db:migrate:local`), add codegen overrides if needed, and regenerate `apps/server/src/db/types.ts` with `pnpm db:types`
- [X] T007 [P] Schema test in `apps/server/test/repositories/comments-schema.test.ts`: the body/deleted `CHECK` refuses a deleted comment with text and a live one without; `comment_count` can't go negative; one mention row per person per comment
- [X] T008 Better change records (research R3, data-model.md `change_event` payloads), test first in `apps/server/test/routes/change-payloads.test.ts`:
  - `task.moved` records `fromColumnId` (`apps/server/src/repositories/tasks.ts` `moveTask`);
  - `task.updated` records `fromTitle` when the title changes (`patchTask`);
  - `archiveTask` and `restoreTask` in `apps/server/src/repositories/hierarchy.ts` also insert one `task.archived` or `task.restored` event per descendant, with `archiveRootId`, by one guarded `INSERT … SELECT` in the same batch, with IDs from `lower(hex(randomblob(16)))` and per-subject sequences.

  The 003 budgets must still pass
- [X] T009 [P] Catalogue keys for every row of the spec's Communication table in `apps/web/src/i18n/en.json` under `comments.*`, `timeline.*` and `activity.*` (with i18next plurals for counts); regenerate types with `pnpm exec i18next-cli types`; `pnpm i18n:check` passes

**Checkpoint**: schema, shared rules and richer change records in place.

---

## Phase 3: User Story 1 – Discuss a task (Priority: P1) 🎯 MVP

**Goal**: comment on a task; edit and delete your own; admins delete anyone's; counts on cards and
rows.

**Independent Test**: as a Member, comment, edit, delete; as another Member, see the comment, the
"edited" mark and the placeholder; as a Viewer, read only; check the counts (quickstart 1–6).

### Tests for User Story 1

- [X] T010 [P] [US1] Route tests in `apps/server/test/routes/comments.test.ts`:
  - create, edit and delete with the response shapes of contracts/http-api.md;
  - author-only edit; author-or-admin delete; deployment admin counts as admin;
  - Viewers `FORBIDDEN`; archived task `TASK_ARCHIVED`, archived project `PROJECT_ARCHIVED`, archived workspace `WORKSPACE_ARCHIVED`;
  - `COMMENT_DELETED` on a second delete or an edit after delete;
  - `VALIDATION_FAILED` with `reason` and `count`;
  - `commentCount` up and down;
  - each write records its event in the same batch, with no text in `changes`
- [X] T011 [P] [US1] Deleted text test in `apps/server/test/security/comment-deletion.test.ts`: after a delete, no endpoint (comment responses, task timeline, project activity) and no `change_event` row contains the text (FR-004, research R4)
- [X] T012 [P] [US1] Budget tests in `apps/server/test/budgets/comments.test.ts` with literal paths: `POST /api/workspaces/${id}/tasks/${ref}/comments`, `PATCH` and `DELETE /api/workspaces/${id}/comments/${commentId}`, 4 queries each
- [X] T013 [P] [US1] Web tests in `apps/web/test/comments.test.tsx`:
  - post a comment (shown at once, kept after the server answers, put back with the error on failure);
  - edit and cancel;
  - delete with confirmation, then the placeholder;
  - actions shown only to whoever may use them;
  - Viewer and archived notices instead of the composer;
  - empty and too-long messages;
  - the count on a card and a list row ("2 comments" accessible name)
- [X] T014 [P] [US1] e2e `apps/web/e2e/comments.spec.ts` (quickstart 1–6): Markdown rendering and links, edit, delete, admin delete, Viewer read-only, counts

### Implementation for User Story 1

- [X] T015 [US1] Repository `apps/server/src/repositories/comments.ts`:
  - scoped context read (task and project live, comment author and state; data-model.md `comment.workspace_id` filters every query);
  - `createComment`, `editComment`, `deleteComment`, each one guarded batch: comment row, counter on data-model.md `task.comment_count`, `change_event` through `changeEventInsert`, read-back;
  - delete sets data-model.md `comment.body` to null and fills `comment.deleted_at` and `comment.deleted_by`; edit sets `comment.edited_at`;
  - `changes === 0` re-reads and reports the right error
- [X] T016 [US1] Routes in `apps/server/src/routes/comments.ts` (zod-openapi schemas in `apps/server/src/http/comment-schemas.ts`), mounted in `apps/server/src/index.ts`, inlined `[requireSession, workspaceAccess(...)]` per route; add `commentCount` to `TASK_SELECT` and the task schema (`apps/server/src/repositories/tasks.ts`, `apps/server/src/http/project-schemas.ts`); classify the new routes in `apps/server/test/isolation/workspace-matrix.test.ts`; regenerate the client types (`pnpm --filter @ppm/server types:client`) and the OpenAPI snapshot (`pnpm --filter @ppm/server openapi:update`)
- [X] T017 [P] [US1] Client functions in `apps/web/src/lib/comments.ts`: create, edit and delete, with optimistic cache updates and revert, and `commentCount` patched into cached tasks
- [X] T018 [US1] Components:
  - `apps/web/src/components/tasks/CommentComposer.tsx`: a textarea labelled "Add a comment", the Markdown hint, `mod+Enter`, length messages, keeps its text on failure;
  - `apps/web/src/components/tasks/TimelineEntry.tsx`: a comment with author, time, "edited", rendered Markdown, a "Comment actions" menu with Edit (inline textarea "Edit comment", Save and Cancel) and Delete (ConfirmDialog), and the "Comment deleted" placeholder;
  - read-only display mode in `apps/web/src/components/ui/inline-markdown.tsx` (research R11).

  Follow contracts/ui-contract.md names
- [X] T019 [US1] Mount an Activity section on the task page in `apps/web/src/components/tasks/TaskDetail.tsx`, with comments only for now; it gains the full timeline in US2. Add the comment count (speech-bubble icon in `apps/web/src/components/icons.tsx`) to `apps/web/src/components/tasks/TaskCard.tsx` and `apps/web/src/components/tasks/TaskTree.tsx`

**Checkpoint**: comments work end to end; quickstart 1–6 pass.

---

## Phase 4: User Story 2 – See what happened to a task (Priority: P1) 🎯 MVP

**Goal**: one timeline of comments and changes, plain sentences, paged, with a comments-only filter.

**Independent Test**: make one change of each kind and read the timeline; switch the filter and
reload (quickstart 7–9).

### Tests for User Story 2

- [X] T020 [P] [US2] Route tests in `apps/server/test/routes/timeline.test.ts`:
  - newest-first pages by `sequence` with a cursor;
  - `filter=comments`;
  - `comment.edited` and `comment.deleted` not listed;
  - the `comment` state on `comment.created` entries;
  - `people` (with `inWorkspace`) and `tasks` maps cover every referenced ID;
  - descendant archive events appear on the subtask;
  - outsiders `NOT_FOUND`
- [X] T021 [P] [US2] Budget test in `apps/server/test/budgets/timeline.test.ts`: `GET /api/workspaces/${id}/tasks/${ref}/timeline` within 4
- [X] T022 [P] [US2] Sentence tests in `apps/web/test/timeline-sentences.test.ts`:
  - one sentence for every action in `CHANGE_ACTIONS` (fails when a new action has none);
  - old payloads without `fromColumnId` or `fromTitle`;
  - "via the API", "via MCP", "via a plugin";
  - assignee lists by name; "archived {task} with its subtasks"
- [X] T023 [P] [US2] Web tests in `apps/web/test/timeline.test.tsx`: oldest at the top with "Show earlier activity", the filter radio group remembered in `localStorage` key `ppm.timeline.filter` (data-model.md Browser state), `time` elements with full dates
- [X] T024 [P] [US2] e2e `apps/web/e2e/timeline.spec.ts` (quickstart 7 and 9)

### Implementation for User Story 2

- [X] T025 [US2] Repository `apps/server/src/repositories/timeline.ts`: `taskTimeline(d1, scope, ref, cursor, filter)`, keyset by `sequence` over `change_event` for the task (research R1, R2, R9), left join `comment`, then one read for the `people` and `tasks` maps (research R8, R13)
- [X] T026 [US2] Route `GET /workspaces/{id}/tasks/{ref}/timeline` in `apps/server/src/routes/comments.ts` with its schema; isolation classification; client types and the OpenAPI snapshot
- [X] T027 [P] [US2] `apps/web/src/lib/timeline.ts`: the infinite query (pages reversed for display), the filter preference, and `sentenceFor(entry, { people, tasks, columns, t })`, mapping every action and payload to catalogue keys (research R8)
- [X] T028 [US2] `apps/web/src/components/tasks/Timeline.tsx`: the `region` "Activity", the filter, "Show earlier activity", the `list` of `TimelineEntry` (change entries and comments), the composer at the end. Replace the comments-only section from T019 in `TaskDetail.tsx`

**Checkpoint**: MVP: comments and history on every task; quickstart 1–9 pass.

---

## Phase 5: User Story 3 – Mention someone (Priority: P2)

**Goal**: "@" suggests members; mentions show the current name and link to the member list; stored
for later notifications.

**Independent Test**: mention a member, rename them, remove them; "@" with no match (quickstart
10–11).

### Tests for User Story 3

- [X] T029 [P] [US3] Server tests in `apps/server/test/routes/comment-mentions.test.ts`:
  - stored once per person (data-model.md `comment_mention` primary key) and replaced on edit;
  - removed on delete;
  - non-members refused with `NOT_A_MEMBER` and their `userIds`;
  - an edit may keep a former member already mentioned;
  - deployment admins may be mentioned
- [X] T030 [P] [US3] Web tests in `apps/web/test/mention-textarea.test.tsx`: suggestions on "@" plus letters, Up, Down, Enter, Tab and Escape, `aria-activedescendant`, the token inserted, the no-match message; and the rendered mention showing the current name, the member-list link and "No longer in this workspace"
- [X] T031 [P] [US3] e2e additions to `apps/web/e2e/comments.spec.ts` (quickstart 10–11), keyboard only

### Implementation for User Story 3

- [X] T032 [US3] Mention validation and storage in `apps/server/src/repositories/comments.ts`: the context read checks that mentioned IDs are members or deployment admins (or already mentioned, on edit); the batch replaces `comment_mention` rows (data-model.md `comment_mention.workspace_id` set from the scope)
- [X] T033 [P] [US3] `apps/web/src/components/ui/mention-textarea.tsx` (research R7, contracts/ui-contract.md), used by `CommentComposer.tsx` and the edit box in `TimelineEntry.tsx`
- [X] T034 [P] [US3] The mention rule in `apps/web/src/components/ui/inline-markdown.tsx`: it runs before markdown-it's link rule, accepts only valid IDs, and renders "@{current name}" from a `people` lookup with the former-member hint; member rows in `apps/web/src/routes/_app/workspace/$id/members.tsx` get `id="member-{userId}"`

**Checkpoint**: mentions work and are stored.

---

## Phase 6: User Story 4 – Catch up on a project (Priority: P3)

**Goal**: the project's Activity view, newest first, linking to tasks.

**Independent Test**: changes and comments on several tasks, then read and follow links
(quickstart 12).

- [X] T035 [P] [US4] Route and budget tests in `apps/server/test/routes/project-activity.test.ts` and `apps/server/test/budgets/project-activity.test.ts` (`GET /api/workspaces/${id}/projects/${key}/activity`, 4 queries):
  - newest first by `(created_at, id)` with a cursor;
  - excerpts of 280 characters;
  - deleted comments and `archiveRootId` events left out;
  - project-level changes included;
  - `filter=comments`
- [X] T036 [US4] `projectActivity` in `apps/server/src/repositories/timeline.ts` using `change_event_project_idx`, and its route in `apps/server/src/routes/comments.ts`; isolation classification; client types; OpenAPI snapshot
- [X] T037 [US4] Page `apps/web/src/routes/_app/workspace/$id_/p/$key/activity.tsx` (the `list` "Project activity", task links, the filter, "Show older activity", the empty state); add the "Activity" view link in `apps/web/src/routes/_app/workspace/$id_/p/$key/route.tsx`; web tests in `apps/web/test/project-activity.test.tsx`; regenerate the route tree with `npx vite build`

**Checkpoint**: project activity readable.

---

## Phase 7: User Story 5 – See new comments as they're written (Priority: P3)

**Goal**: comments, edits, deletions and new activity reach other viewers within 5 seconds without
disturbing what they type.

**Independent Test**: two browsers on one task; comment, edit, delete and rename in one while
typing in the other (quickstart 13).

- [X] T038 [P] [US5] Hub test additions in `apps/server/test/live/project-hub.test.ts`: `COMMENT_CREATED`, `COMMENT_UPDATED` and `COMMENT_DELETED` reach other sessions, not the actor's
- [X] T039 [P] [US5] Client test additions in `apps/web/test/project-live.test.tsx`: comment messages refetch the task's timeline, the project's activity and the column pages; a message arriving while typing leaves the composer's text in place (FR-024)
- [X] T040 [US5] Publish the three messages from the comment routes in `apps/server/src/routes/comments.ts` via `publishToProject`, and handle them, and the timeline refetch for 003's messages, in `apps/web/src/lib/project-live.ts`; update the message table in both contract copies if anything changed
- [X] T041 [US5] Two-browser e2e in `apps/web/e2e/live-comments.spec.ts` (quickstart 13)

**Checkpoint**: all stories done.

---

## Phase 8: Polish and cross-cutting

- [X] T042 Extend `apps/server/test/isolation/workspace-matrix.test.ts`: every new endpoint refuses outsiders with `NOT_FOUND` and Viewers' writes with `FORBIDDEN`, with real comments in workspace B (FR-020, SC-005)
- [X] T043 [P] Extend `apps/server/test/security/change-events-completeness.test.ts` with the comment writes (FR-021)
- [X] T044 [P] Performance e2e `apps/web/e2e/perf-timeline.spec.ts`: an SQL seed helper in `apps/web/e2e/support.ts` (2,000 events and 500 comments on one task; 200,000 events in one project), asserting the latest entries within 1 second (SC-002)
- [X] T045 [P] Add the task page with a timeline and mentions, and the project Activity view, to `apps/web/e2e/a11y.spec.ts` in both themes (SC-006)
- [X] T046 [P] Add the comment flows (post, mention by keyboard, edit, delete, filter) to `apps/web/e2e/keyboard.spec.ts`
- [ ] T047 Run every 001–003 test, and fix only what this feature broke
- [ ] T048 Run the full gates: `pnpm check`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm openapi:check`, `pnpm db:types --verify`, `pnpm test`, `pnpm --filter @ppm/server test:coverage`, `pnpm test:e2e`. Fix any failures
- [X] T049 Visual review: screenshot the task page with a long timeline and the Activity view in Light and Dark at 1280 px and 375 px; fix spacing, hierarchy and state issues
- [X] T050 Run the quickstart scenarios and record the results in `specs/004-comments-activity/quickstart.md`; scenario 16 (screen reader) stays unverified until a person runs it
- [X] T051 Review: one reviewer subagent per reviewer type over the changed files (diff against `003-projects-tasks`), fix the real findings, and re-run T048

---

## Dependencies and execution order

- **Setup (T001–T002)** first.
- **Foundational (T003–T009)** blocks every story:
  - T003, T004 and T005 before T006;
  - T006 → T007 and T008.
- **US1 (T010–T019)** after Foundational:
  - T015 → T016 → T017 → T018 → T019.
- **US2 (T020–T028)** after US1's T015–T016 (the timeline shows comments):
  - T025 → T026;
  - T027 → T028.
- **US3 (T029–T034)** after US1:
  - T032 needs T015;
  - T033 and T034 need T018.
- **US4 (T035–T037)** after US2's T025.
- **US5 (T038–T041)** after US1 and US2.
- **Polish (T042–T051)** after all stories.

## Parallel examples

- **Foundational:** T003, T004, T005 and T009 together; then T007 and T008 once T006 is done.
- **US1 tests:** T010–T014 together; T017 alongside T015–T016.
- **US2:** T020–T024 together; T027 alongside T025–T026.
- **US3 and US4** can run in parallel after US2: different files, apart from
  `routes/comments.ts`, which both extend.

## Implementation strategy

1. **MVP:** Setup, Foundational, US1 and US2: comments and the task history. Validate with
   quickstart 1–9.
2. **Then US3:** mentions (quickstart 10–11).
3. **Then US4 and US5:** project activity and live updates (quickstart 12–13).
4. **Then Polish:** isolation, deleted-text, performance, accessibility, the gates, the visual
   review, the quickstart and reviewers.
