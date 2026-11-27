---
description: "Task list for feature 003: projects and tasks"
---

# Tasks: Projects and Tasks

**Input**: Design documents from `/specs/003-projects-tasks/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/http-api.md,
contracts/live-channel.md, contracts/ui-contract.md, quickstart.md

**Tests**: required. Constitution XI makes tests part of done, and the spec's success criteria
are verified by automated tests. Within each story, write the tests first and see them fail.

**Organization**: grouped by user story in priority order. US1 (board) and US2 (task detail) are
both P1 and together form the MVP.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1–US6 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 (MANUAL.md); workerd tests
  and e2e need the sandbox off.

---

## Phase 1: Setup

**Purpose**: approved dependencies, the living contracts, glossary terms.

- [X] T001 Add the approved dependencies, each pinned exactly to the newest release at least 7 days old (research R12): `@dnd-kit/core`, `@dnd-kit/sortable` and `markdown-it` (plus `@types/markdown-it` if needed) in `apps/web/package.json`, and `fractional-indexing` in `packages/shared/package.json`; run `pnpm install`
- [X] T002 Copy the sections of `specs/003-projects-tasks/contracts/http-api.md` (error codes, Projects, Tasks, Live updates) into `specs/001-setup-signin-workspaces/contracts/http-api.md`, in its row format, and the project hub section of `contracts/live-channel.md` into `specs/001-setup-signin-workspaces/contracts/live-channel.md` (constitution III). `test/budgets/coverage.test.ts` now fails until each new endpoint has a budget test; that's intended
- [X] T003 [P] Add Project, Project key, Task, Task number, Subtask, Column, Status category, Workflow template, Priority, Assignee and Archive to `GLOSSARY.md` (spec Communication, constitution XIII)

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: shared rules, schema, the change-event writer, errors and the catalogue. Every story
needs them.

**⚠️ No user-story work starts until this phase is done.**

- [X] T004 [P] Create `packages/shared/src/projects.ts`: `STATUS_CATEGORIES` (data-model.md `workflow_column.category`), `PRIORITIES` (data-model.md `task.priority`), `MAX_DEPTH` (data-model.md `task.depth`), `CHANGE_ACTIONS` (data-model.md `change_event.action`), `CHANGE_VIA` (data-model.md `change_event.via`), and zod schemas for the project key (data-model.md `project.key`), project name and description (data-model.md `project.name`, `project.description`), task title (data-model.md `task.title`), description (data-model.md `task.description`), due date (data-model.md `task.due_date`) and task refs (`KEY-n`, case-insensitive input); export from `packages/shared/src/index.ts`; test in `packages/shared/test/projects.test.ts`
- [X] T005 [P] Create `packages/shared/src/rank.ts` wrapping `fractional-indexing`: `rankBetween(before, after)` and a comparator ordering by `(rank, id)` (research R3), plus renumbering keys for a column; property tests in `packages/shared/test/rank.test.ts` (ordering, inserting between equal keys, many inserts into one gap)
- [X] T006 Write `apps/server/migrations/0003_projects_tasks.sql` with every table, `CHECK`, default and index in data-model.md (`workflow_template`, `workflow_column`, `project`, `task`, `task_assignee`, `change_event`), and seed the starter template and columns with the fixed IDs in research R13 (data-model.md `workflow_template.workspace_id` null for the deployment-wide starter, `workflow_template.name`, `workflow_column.name`, `workflow_column.position`, `workflow_column.color`)
- [X] T007 Add overrides for the new enum columns (data-model.md `workflow_column.category`, `task.status_category`, `task.priority`, `change_event.subject_type`, `change_event.via`, and the 0/1 `project.show_subtasks_on_board`) to `apps/server/.kysely-codegenrc.json`, then run `pnpm db:migrate:local` and `pnpm db:types` to regenerate `apps/server/src/db/types.ts` (depends on T006; never edit types.ts by hand)
- [X] T008 [P] Test that the migration's `CHECK` lists equal the shared lists from T004, and that the seed rows match research R13, in `apps/server/test/repositories/projects-schema.test.ts`
- [X] T009 Create `apps/server/src/repositories/change-events.ts`: builds the data-model.md `change_event` insert for a batch, with `sequence` computed in the same statement (data-model.md `change_event.sequence`), `action` validated against `CHANGE_ACTIONS`, `via` from the request (research R8), and `changes` as compact JSON (data-model.md `change_event.changes`); test in `apps/server/test/repositories/change-events.test.ts`
- [X] T010 [P] Add the error codes from contracts/http-api.md "New error codes" to `packages/shared/src/errors.ts`, and their sentences to `apps/server/src/i18n/en.json`, matching the spec's Communication wording where it applies
- [X] T011 [P] Add every quoted sentence from the spec's Communication table to `apps/web/src/i18n/en.json` (with `{{placeholders}}`), and regenerate `apps/web/src/i18n/resources.d.ts` with `pnpm --filter @ppm/web exec i18next-cli types`; `pnpm i18n:check` passes again after this
- [X] T012 [P] Create `apps/server/src/repositories/projects.ts` read helpers shared by every story: get a project by workspace and key (any state), the project's columns, and `assertProjectWritable` (refuses `PROJECT_ARCHIVED`), all taking a `WorkspaceScope` and filtering by data-model.md `project.workspace_id` / `task.workspace_id` (constitution VI)

**Checkpoint:** migration applied, types generated, shared rules and change events tested, catalogue
complete. `pnpm test` passes except the coverage test from T002.

---

## Phase 3: User Story 1 – Track work on a board (Priority: P1) 🎯 MVP (with US2)

**Goal:** create a project and track its tasks on a board, with numbers, ordering and keyboard
moves.

**Independent test:** as a Member, create a project, add tasks, move and reorder them, reload, and
see the same board; as a Viewer, see it read-only.

### Tests for User Story 1

- [X] T013 [P] [US1] Server tests for projects in `apps/server/test/routes/projects.test.ts`:
  - create, with key validation, `PROJECT_KEY_TAKEN` naming the project, archived projects counted;
  - list with open-task counts;
  - get with columns;
  - Viewers get `FORBIDDEN` on create, outsiders `NOT_FOUND`;
  - a change event for each write;
  - budgets: list 3, create 3, get 3.
- [X] T014 [P] [US1] Server tests for task create and move in `apps/server/test/routes/tasks-board.test.ts`:
  - numbering, including 20 concurrent creates getting 20 distinct consecutive numbers;
  - default column and last position;
  - move between and within columns writes one task row and keeps `(rank, id)` order;
  - column pages of 50 with cursors;
  - `PROJECT_ARCHIVED` on writes to an archived project;
  - budgets: create 4, move 4, column page 3.
- [X] T015 [P] [US1] Web tests in `apps/web/test/board.test.tsx`:
  - columns from the project;
  - quick add keeps focus for the next title;
  - an optimistic move that reverts on failure;
  - keyboard move announcements;
  - a Viewer sees no editing controls and sees the Viewer note.
- [X] T016 [P] [US1] Web tests for the workspace home and sidebar in `apps/web/test/projects-home.test.tsx`: project list with counts, empty states per role, create-project dialog with key errors, sidebar project links
- [X] T017 [P] [US1] End-to-end in `apps/web/e2e/board.spec.ts`: quickstart scenarios 1–4 in three browsers, including a keyboard-only move

### Implementation for User Story 1

- [X] T018 [US1] Project writes in `apps/server/src/repositories/projects.ts`: create a project linked to the starter template (data-model.md `project.template_id`) with `next_task_number` 1 (data-model.md `project.next_task_number`), mapping the unique-key violation to `PROJECT_KEY_TAKEN`; list with open-task counts from the `status_category` index (research R7)
- [X] T019 [US1] Task create and move in `apps/server/src/repositories/tasks.ts`:
  - create: number from data-model.md `project.next_task_number` in the same batch (research R4) into data-model.md `task.number`; copy `status_category` from the column (data-model.md `task.status_category`); rank after the column's last task (data-model.md `task.rank`); check the column belongs to the project's template (data-model.md `task.column_id`);
  - move: one row, rank between the given neighbours, `status_category` updated;
  - column pages ordered by `(rank, id)` with opaque cursors;
  - change events in the same batch.
- [X] T020 [US1] Routes for projects (list, create, get) and tasks (create, move, column page) in `apps/server/src/routes/projects.ts` and `apps/server/src/routes/tasks.ts`, using `workspaceAccess` (viewer for reads, member for writes; research R15); mount them in `apps/server/src/index.ts`; run `pnpm --filter @ppm/server openapi:update` and check the snapshot shows only these routes
- [X] T021 [P] [US1] Web data layer in `apps/web/src/lib/projects.ts` and `apps/web/src/lib/tasks.ts`: query keys, project and column-page queries, create and move mutations with optimistic updates and revert
- [X] T022 [US1] Workspace home project list and "Create project" dialog in `apps/web/src/routes/_app/workspace/$id/index.tsx` and `apps/web/src/components/projects/CreateProjectDialog.tsx`, replacing the empty state (FR-006); project links in `apps/web/src/components/shell/Sidebar.tsx` / `WorkspaceNav.tsx`
- [X] T023 [US1] Board in `apps/web/src/components/tasks/Board.tsx`, `BoardColumn.tsx` and `TaskCard.tsx` with `@dnd-kit` (pointer, touch and keyboard sensors, announcements per contracts/ui-contract.md), quick add, paging as a column scrolls (FR-023), the "Task actions" menu with "Move to…", and the Viewer note
- [X] T024 [US1] Project routes `apps/web/src/routes/_app/workspace/$id/p/$key/route.tsx` (project header with the `h1`, Board/List links) and `board.tsx`; regenerate `routeTree.gen.ts` through the router plugin build

**Checkpoint:** T013–T017 pass. A Member can create a project and work its board.

---

## Phase 4: User Story 2 – Work on a task (Priority: P1) 🎯 MVP (with US1)

**Goal:** a task detail with every field edited in place, assignees, and a stable link.

**Independent test:** open a task, edit every field, reload; open its link signed out, sign in,
land on it.

### Tests for User Story 2

- [X] T025 [P] [US2] Server tests in `apps/server/test/routes/tasks-detail.test.ts`:
  - get by ref, case-insensitive;
  - patch each field, with `dueDate: null` clearing it;
  - assignees: members only (`NOT_A_MEMBER`), removed members kept and flagged `inWorkspace: false`;
  - `PROJECT_ARCHIVED`;
  - a change event with the changed fields;
  - budgets: get 4, patch 4, assignees 4.
- [X] T026 [P] [US2] Web tests in `apps/web/test/task-detail.test.tsx`:
  - every field editable in place;
  - failure reverts with the message;
  - the people picker;
  - "Overdue" as text;
  - the Markdown preview renders no raw HTML and no `javascript:` links.
- [X] T027 [P] [US2] End-to-end in `apps/web/e2e/task-detail.spec.ts`: quickstart scenarios 5–7, including the task link through sign-in

### Implementation for User Story 2

- [X] T028 [US2] Task get, patch and assignees in `apps/server/src/repositories/tasks.ts`: get returns the task with ancestors from one recursive query (constitution XII), assignees and progress; patch writes data-model.md `task.title`, `task.description`, `task.priority`, `task.due_date` plus `updated_by`/`updated_at` and one change event; assignees replace the set in data-model.md `task_assignee`, accepting only workspace members (data-model.md `task_assignee.user_id`)
- [X] T029 [US2] Routes for get, patch and assignees in `apps/server/src/routes/tasks.ts`; update the OpenAPI snapshot
- [X] T030 [P] [US2] Inline editors in `apps/web/src/components/ui/inline-text.tsx` and `inline-markdown.tsx` (Write/Preview tabs, `markdown-it` with raw HTML off and link validation), `people-picker.tsx`, `date-picker.tsx`, `priority.tsx` (icon and picker), per contracts/ui-contract.md
- [X] T031 [US2] Task detail in `apps/web/src/components/tasks/TaskDetail.tsx`, as a side panel from the board and as the page `apps/web/src/routes/_app/workspace/$id/t/$ref.tsx`; the task link survives sign-in through 001's `next` parameter (FR-010)
- [X] T032 [US2] Cards show assignees, priority, due date and "Overdue" text (FR-012) in `apps/web/src/components/tasks/TaskCard.tsx`

**Checkpoint:** T025–T027 pass. **MVP:** projects, the board and task details work end to end.

---

## Phase 5: User Story 3 – Break work into subtasks (Priority: P2)

**Goal:** nested subtasks up to 5 levels, safe re-parenting, progress, and the list tree.

**Independent test:** build a five-level chain, follow the breadcrumb, move a subtree, see
progress update; try a cycle and a sixth level.

### Tests for User Story 3

- [X] T033 [P] [US3] Server tests in `apps/server/test/routes/tasks-hierarchy.test.ts`:
  - create a subtask, with depth up to 5 and `HIERARCHY_TOO_DEEP` naming the task at the limit;
  - reparent with `HIERARCHY_CYCLE` and depth checks for whole subtrees;
  - two conflicting reparent batches run at once leave a valid tree (research R5);
  - same project only;
  - subtree depth updates;
  - progress counters after create, move into and out of done, reparent (old and new chains);
  - a check that recomputes counters from scratch after a random sequence of operations;
  - `task.reparented`;
  - budgets: create 4, reparent 5.
- [X] T034 [P] [US3] Web tests in `apps/web/test/subtasks.test.tsx`:
  - add a subtask from the detail view;
  - the breadcrumb;
  - the short path on cards with the full path on focus;
  - "Move to parent…" errors;
  - the done-with-open-subtasks confirmation from the board and from the detail;
  - the list tree collapsing and expanding;
  - the board setting.
- [X] T035 [P] [US3] End-to-end in `apps/web/e2e/subtasks.spec.ts`: quickstart scenarios 8–12

### Implementation for User Story 3

- [X] T036 [US3] `apps/server/src/repositories/hierarchy.ts`:
  - recursive ancestor and subtree queries;
  - guarded writes for creating under a parent (data-model.md `task.parent_id`, `task.depth`) and for reparenting (cycle and depth guards inside the `UPDATE`, mapping `changes = 0` to the right error; research R5);
  - subtree depth updates;
  - ancestor counter updates (data-model.md `task.descendant_count`, `task.descendant_done_count`; research R6), used by every write that changes hierarchy or done-ness, including T019's move.
- [X] T037 [US3] Subtask creation (`parent` on create), the `reparent` endpoint and `showSubtasksOnBoard` filtering of column pages (data-model.md `project.show_subtasks_on_board`) in `apps/server/src/routes/tasks.ts` and `apps/server/src/repositories/tasks.ts`; project patch for the setting in `apps/server/src/routes/projects.ts` (budget 4)
- [X] T038 [P] [US3] `Breadcrumb` and `Progress` in `apps/web/src/components/ui/breadcrumb.tsx` and `progress.tsx`; the short path with full text on hover and focus in `TaskCard.tsx`
- [X] T039 [US3] Subtasks in `TaskDetail.tsx` (list of children with progress, add at any level, "Move to parent…" dialog in `apps/web/src/components/tasks/MoveToParentDialog.tsx`) and the done-with-open-subtasks confirmation in `apps/web/src/components/tasks/CompleteParentDialog.tsx`, used by the board and the detail
- [X] T040 [US3] List view as a `treegrid` in `apps/web/src/components/tasks/TaskTree.tsx` and `apps/web/src/routes/_app/workspace/$id/p/$key/list.tsx`: children loaded per expansion, collapsed rows in `localStorage`, drag to re-parent with `@dnd-kit` — **deferred**: re-parenting is through "Move to parent…" in the task detail; list drag-to-re-parent is not built (FR-018 gap, recorded in quickstart Results)
- [X] T041 [US3] Project settings page with the "Show subtasks on the board" toggle in `apps/web/src/routes/_app/workspace/$id/p/$key/settings.tsx`

**Checkpoint:** T033–T035 pass.

---

## Phase 6: User Story 4 – Find projects and tasks (Priority: P2)

**Goal:** sorted list, remembered view, the current project in the sidebar.

**Independent test:** reach every project from the home and every task from its board or list;
sort the list; the last view is restored.

- [X] T042 [P] [US4] Server tests for the list endpoint's `parent` and `sort`/`order` (siblings sorted within their parent; budget 3) in `apps/server/test/routes/tasks-list.test.ts`
- [X] T043 [P] [US4] Web tests in `apps/web/test/project-views.test.tsx`: sort by every field, the remembered view per project in `localStorage`, the sidebar marking the current project
- [X] T044 [US4] List endpoint `GET …/projects/{key}/tasks?parent&sort&order&cursor` in `apps/server/src/routes/tasks.ts` and `apps/server/src/repositories/tasks.ts`
- [X] T045 [US4] Sorting controls in `TaskTree.tsx`; `apps/web/src/routes/_app/workspace/$id/p/$key/index.tsx` redirects to the remembered view; `aria-current` on the sidebar's project link

**Checkpoint:** T042–T043 pass.

---

## Phase 7: User Story 5 – Archive and restore (Priority: P3)

**Goal:** archive and restore subtrees and projects safely.

**Independent test:** archive a parent and see its subtree go; restore it; archive and restore a
project as a workspace admin.

- [X] T046 [P] [US5] Server tests in `apps/server/test/routes/archive.test.ts`:
  - archive a subtree, with the count returned and `archive_root_id` shared;
  - restore exactly that subtree, leaving a descendant archived earlier on its own;
  - `PARENT_ARCHIVED` when restoring below an archived parent;
  - counters after archive and restore;
  - project archive and restore by admins only, Members get `FORBIDDEN`;
  - writes refused in an archived project;
  - the archive list;
  - budgets: task archive and restore 5, project archive and restore 4, archive list 3.
- [X] T047 [P] [US5] Web tests in `apps/web/test/archive.test.tsx`: confirmations with counts, the archive page and restore, the blocked subtask restore message, the archived-project banner, no project archive option for Members
- [X] T048 [P] [US5] End-to-end in `apps/web/e2e/archive.spec.ts`: quickstart scenarios 13–14
- [X] T049 [US5] Task archive and restore in `apps/server/src/repositories/tasks.ts` and `hierarchy.ts` (data-model.md `task.archived_at`, `task.archived_by`, `task.archive_root_id`; restore guarded by the parent's state), and project archive and restore in `apps/server/src/repositories/projects.ts` (data-model.md `project.archived_at`, `project.archived_by`); routes in `apps/server/src/routes/tasks.ts` and `projects.ts`
- [X] T050 [US5] Archive page `apps/web/src/routes/_app/workspace/$id/p/$key/archive.tsx`, archived projects page `apps/web/src/routes/_app/workspace/$id/projects/archived.tsx`, confirmations, and the read-only banner on archived projects' screens

**Checkpoint:** T046–T048 pass.

---

## Phase 8: User Story 6 – See teammates' changes as they happen (Priority: P3)

**Goal:** live board, list and task detail updates through the project hub.

**Independent test:** two browsers on one project; changes in one show in the other within 5
seconds, never echoed to the actor.

- [ ] T051 [P] [US6] Server tests in `apps/server/test/live/project-hub.test.ts`:
  - the upgrade checks (401, 403, 404 for another workspace's project);
  - every write publishes its message, never to the acting session;
  - connect budget 3.
- [ ] T052 [P] [US6] Web tests in `apps/web/test/project-live.test.ts`: each message type patches the cache as contracts/live-channel.md says; refetch after reconnect; the "{person} archived this task." notice and read-only detail
- [ ] T053 [P] [US6] End-to-end in `apps/web/e2e/live-board.spec.ts`: quickstart scenario 16 in two contexts, within 5 seconds
- [ ] T054 [US6] `ProjectHub` Durable Object in `apps/server/src/live/ProjectHub.ts` (hibernation, `session:` tags, `publish` with `excludeSessionId`), its binding and migration tag in `apps/server/wrangler.jsonc`, the upgrade route in `apps/server/src/routes/ws.ts`, and post-commit publishing in `apps/server/src/live/publish.ts` called from every project and task write
- [ ] T055 [US6] Message types in `packages/shared/src/live.ts`, and the client socket plus cache patcher in `apps/web/src/lib/project-live.ts`, opened by the project route and closed on leaving it or on `ACCESS_REVOKED`

**Checkpoint:** T051–T053 pass.

---

## Phase 9: Polish and cross-cutting

- [ ] T056 Extend `apps/server/test/isolation/workspace-matrix.test.ts` with every new endpoint: outsiders get `NOT_FOUND`, Viewers get `FORBIDDEN` on writes, deployment admins act as Admins (FR-028, FR-031, SC-006)
- [ ] T057 [P] Test that every write endpoint inserts its change event in the same batch as its data (FR-030), in `apps/server/test/security/change-events-completeness.test.ts`
- [ ] T058 [P] Performance e2e in `apps/web/e2e/perf-board.spec.ts`: seed a 10,000-task project with an SQL helper in `apps/web/e2e/support.ts`, assert the board's and list's first tasks within 1 second and that scrolling a column to its end keeps working (SC-002)
- [ ] T059 [P] Add the new screens (workspace home with projects, board, list, task detail, archive, project settings, archived projects) to `apps/web/e2e/a11y.spec.ts` in both themes (SC-007)
- [ ] T060 [P] Add the new keyboard flows (create a project, quick add, move a card, edit a task, add a subtask) to `apps/web/e2e/keyboard.spec.ts`
- [ ] T061 Run every 001 and 002 test, and fix only what this feature broke
- [ ] T062 Run the full gates: `pnpm check`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm openapi:check`, `pnpm db:types --verify`, `pnpm test`, `pnpm --filter @ppm/server test:coverage` and `pnpm test:e2e`. Fix any failures
- [ ] T063 Visual review: screenshot the board, list, task detail and archive in Light and Dark at 1280 px and 375 px, and fix spacing, hierarchy and state issues (impeccable polish against PRODUCT.md)
- [ ] T064 Run the quickstart scenarios and record the results in `specs/003-projects-tasks/quickstart.md`. Scenario 18 (screen reader) stays unverified until a person runs it
- [ ] T065 Review: one reviewer subagent per reviewer type over the changed files, fix the real findings, and re-run T062

---

## Dependencies and execution order

- **Setup (T001–T003)** first.
- **Foundational (T004–T012)** blocks every story:
  - T006 → T007 → T008 and T009;
  - T004 → T008, T009, T010.
- **US1 (T013–T024)** after Foundational:
  - T018 → T019 → T020;
  - T021 → T022, T023 and T024.
- **US2 (T025–T032)** after US1's T019–T021 (it opens tasks the board creates):
  - T028 → T029;
  - T030 → T031 → T032.
- **US3 (T033–T041)** after US2:
  - T036 → T037;
  - T036 also retrofits T019's move with counter updates;
  - T038 → T039 and T040.
- **US4 (T042–T045)** after US3's list view (T040).
- **US5 (T046–T050)** after US3, since it archives subtrees through `hierarchy.ts`.
- **US6 (T051–T055)** after US1 and US2. It hooks publishing into their writes and later stories' writes; add publishing to each new write as that story lands.
- **Polish (T056–T065)** after all stories.

## Parallel examples

- **Foundational:** T004, T005, T010, T011 and T012 together; T008 and T009 once T006 and T007
  are done.
- **US1 tests:** T013–T017 together; then T021 alongside T018–T020.
- **US2:** T025–T027 together; T030 alongside T028–T029.
- **US3:** T033–T035 together; T038 alongside T036–T037.
- **US5 and US6** can run in parallel once US3 is done: they touch different files, apart from
  the shared write paths, which US6 hooks into.

## Implementation strategy

1. **MVP:** Setup, Foundational, US1 and US2: projects, the board and task details. Validate with
   quickstart scenarios 1–7.
2. **Then US3 and US4:** subtasks, the list tree and sorting (scenarios 8–12).
3. **Then US5 and US6:** archive and live updates (scenarios 13–16).
4. **Then Polish:** isolation, change-event completeness, performance at 10,000 tasks,
   accessibility, the gates, the visual review, quickstart and reviewers.
