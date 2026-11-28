---
description: "Task list for feature 005: board and task UI refresh"
---

# Tasks: Board and Task UI Refresh

**Input**: Design documents from `/specs/005-board-ui-refresh/`

**Prerequisites**: plan.md (replanned 2026-11-28), spec.md (both clarification sessions),
research.md (R1–R16), data-model.md, contracts/http-api.md, contracts/ui-contract.md, quickstart.md

**Tests**: required. Constitution XI makes tests part of done, and the spec's success criteria are
verified by automated tests. Within each story, write the tests first and see them fail.

**Organization**: grouped by user story in priority order. US1 (drawer, full page and Subtasks
section) and US2 (the new-task dialog) are both P1 and together form the MVP.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1–US5 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 under Node 26 (MANUAL.md,
  toolchain notes); every pnpm command, workerd test and e2e run needs the sandbox off.

---

## Phase 1: Setup

**Purpose**: the approved dependencies, the living contract, glossary and wording.

- [X] T001 Install the owner-approved `lucide-react` 1.77.0 and `@fontsource-variable/geist` 5.3.0 in `apps/web/package.json` (exact versions, as the repo pins) with `pnpm --filter @ppm/web add`; no other package (plan "Primary Dependencies"; no Geist Mono)
- [X] T002 [P] Copy the three endpoint changes in `specs/005-board-ui-refresh/contracts/http-api.md` (create with properties and `position`, column `total`, new projects with `showSubtasksOnBoard: true`) into `specs/001-setup-signin-workspaces/contracts/http-api.md` (constitution III)
- [X] T003 [P] Add "Task drawer" (and "full page" as the task's own page, if the glossary lacks it) to `GLOSSARY.md` (spec Communication)
- [X] T004 [P] Catalogue keys for every row of the spec's Communication table in `apps/web/src/i18n/en.json` (under `newTask.*`, `drawer.*`, `taskPage.*`, `subtasks.*`, `sidebar.*`, `board.*`; "{count} tasks" with i18next plurals; "Subtasks" and "{done}/{total}" as separate keys; no `count` on non-plural keys, see the i18n extract gotcha); regenerate types with `pnpm exec i18next-cli types`; `pnpm i18n:check` passes and `git diff` shows no extractor-made `_one`/`_other` placeholders

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: icons, typeface and tokens every story's screens use.

- [X] T005 Re-export lucide icons under the existing names in `apps/web/src/components/icons.tsx` (research R1), adding the ones the stories need: status by category (circle, half circle, circle-dot, check-circle, x-circle), `ParentIcon` (`ArrowUpRight`, research R16), plus, x, maximize (Open full page), panel-left, kanban, list, activity, archive, settings, user, calendar, message-square, chevrons for priority; keep `aria-hidden` by default; `apps/web/test/no-raw-colours.test.ts` and existing icon users still pass
- [X] T006 Geist as the UI font: import `@fontsource-variable/geist` in `apps/web/src/main.tsx`, set `--font-sans` to Geist with the system stack as fallback in `apps/web/src/styles.css`; `--font-mono` stays the system monospace (research R2)
- [X] T007 Quieter tokens in `apps/web/src/styles.css` (research R9): greyer `--surface`, new `--surface-sunken` for columns, softer `--line` (`--line-strong` keeps 3:1), radii; add the new token's pairs to `apps/web/test/contrast.test.ts` and run it in both themes and every accent
- [X] T008 [P] A no-outside-request check in `apps/web/e2e/support.ts` (`expectOnlySameOrigin(page)`, collecting `page.on("request")` hosts) for SC-006, used by the stories' e2e specs

**Checkpoint**: the app renders with the new icons, font and tokens; every existing test passes.

---

## Phase 3: User Story 1 – Open a task without leaving the board (Priority: P1) 🎯 MVP

**Goal**: cards, list rows and Activity entries open the task in a modal drawer addressed by
`?task=`; task links, "Open full page", ancestors and subtask titles open the task's full page,
laid out like Kaneo's; both share one task body with Kaneo's Subtasks section.

**Independent Test**: open a card, edit every chip, title and description, add, tick and open
subtasks, add a comment, close by Escape, Back and outside click; expand to the full page and
narrow it to 375 px; open an old `/t/` link and a copied `?task=` link; open from the list and
Activity (quickstart 1–7, 5a, 5b).

### Tests for User Story 1

- [X] T009 [P] [US1] Web tests in `apps/web/test/task-drawer.test.tsx`:
  - a card opens the drawer (`dialog` named by the title) with `?task=` in the URL and the card's cached title and chips at once (research R5);
  - Escape, "Close task" and an outside click close it, drop `task` from the URL and return focus to the card; Back closes it when opened in the app, and closing replaces the URL when opened from a link (research R4);
  - the link map (research R4): card, list-row and Activity hrefs carry `?task=`; "Open full page", ancestors, "Subtask of {parent}" and subtask titles go to `/t/{ref}`;
  - Viewer, archived task and archived project are read-only with their 003/004 notices; a task archived by someone else while open shows "{person} archived this task." and stays open;
  - a `?task=` that can't be seen shows "We couldn't find that…" as a `status` notice in place of the drawer and drops `task` from the URL;
  - the drawer header holds, in order, the task number, Archive (only for those who may archive), "Open full page", "Task actions" with "Move to parent…", and "Close task" (FR-002);
  - a title or description being edited is saved when the drawer closes by Escape, "Close task", an outside click or Back (spec Edge Cases "Unsaved edits");
  - a live message that moves the open task to another column updates the drawer's status chip and keeps the drawer open (spec Edge Cases "The open task moves")
- [X] T010 [P] [US1] Web tests in `apps/web/test/task-properties.test.tsx`: in both layouts (`chips` and `panel`), each editor (status, priority, assignees, due date with "Clear") opens in one click, saves at once, updates the cached card, and reverts with feature 003's message on failure; a status change to done on a parent with open subtasks asks first; button names "Status: {column}", "Priority: {priority}", "Assignees: {names or Unassigned}", "Due date: {date or No due date}" (contracts/ui-contract.md)
- [X] T011 [P] [US1] Web tests in `apps/web/test/task-full-page.test.tsx` and `apps/web/test/app-routes.test.tsx` (additions): `/workspace/{id}/t/{KEY-n}` stays the full page with the title as `h1`; breadcrumb "{project} / {KEY-n}" with the project linking to its board; Archive and "Task actions" in the header; the "Properties" `region` comes after the title and before the description in DOM order (research R14); drawer and full page render the same `TaskDetail` sections (plan Risks); board, list and activity routes accept `?task=`
- [X] T012 [P] [US1] Rewrite `apps/web/test/subtasks.test.tsx` for the Subtasks section (research R15, FR-007b, FR-007c): header "Subtasks" with "{done}/{total}" over all descendants; "Add a subtask" opens the field, Enter and Add create and keep it open with focus, Cancel and Escape close it and return focus to "+"; no "+" for Viewers, archived tasks or at the depth limit; ticking moves to the first `done` column (never `cancelled` when a `done` one exists), unticking to the first `todo` column, with the completion confirmation for a subtask with open subtasks, optimistic and reverting on failure; no checkbox without a target column; title links to `/t/{ref}`; avatars or "Unassigned"; on a project that shows subtasks on the board, an added subtask is sent with `position: "top"` and appears first in its cached column (FR-016)
- [X] T013 [P] [US1] e2e `apps/web/e2e/task-drawer.spec.ts` (quickstart 1–7 and 5a): open, chips, offline revert, close three ways and Back, reload with `?task=` reopens the drawer (FR-004), the drawer full screen with "Close task" in view at 375 px (spec Edge Cases "Phone width"), old `/t/` and copied `?task=` links signed out then in, a subtask's parent link then Back to the drawer, "Open full page", a property changed from the full page's "Properties" panel and still set after reload (FR-007a), the 375 px panel order, list and Activity, read-only cases, `expectOnlySameOrigin`

### Implementation for User Story 1

- [X] T014 [US1] Extract the task and project queries, access, live subscription, `useArchivedBy` and not-found logic from `apps/web/src/routes/_app/workspace/$id_/t/$ref.tsx` into a hook in `apps/web/src/lib/task-surface.ts`, used by both shells (research R5); no behaviour change, existing `task-detail`, `comments`, `timeline` and `project-live` web tests still pass
- [X] T015 [US1] `apps/web/src/components/tasks/TaskProperties.tsx`: one set of editors on Base UI Menu (radio items for status and priority, status icon by category) and Popover (the existing `PeoplePicker`; the existing `DatePicker` with "Clear"), in `chips` and `panel` layouts, with a `local` mode (value and onChange, no save) for the new-task dialog; live mode reuses feature 003's `apply`/`cacheTask` save and revert and `useCompleteParentGuard` (research R5)
- [X] T016 [US1] Make `apps/web/src/components/tasks/TaskDetail.tsx` the shared body (research R5, R14): `head` and `body` render slots; "↗ Subtask of {parent}" with `ParentIcon` for subtasks, the ancestor path (`navigation` "Task path"), number and title edited in place with a `headingLevel` prop (2 in the drawer, 1 on the page); then description, `Subtasks` and 004's Activity; every ancestor and parent link pushes `/t/{ref}`; unsaved title or description edits save on unmount (spec Edge Cases)
- [X] T017 [US1] Rebuild `apps/web/src/components/tasks/Subtasks.tsx` as Kaneo's section (research R15): header with "{done}/{total}" from the task's `progress`, "+" and the inline field with "Add" and "Cancel", rows with a native checkbox ("Mark {task} done" / "Mark {task} not done"), the status icon with the status as screen-reader text, the title as a link to `/t/{ref}`, avatars or "?"; ticking through `moveTask` (no neighbours) and `useCompleteParentGuard` to the target column picked from the project's template columns by category; "Load more" kept
- [X] T018 [US1] In `apps/web/src/components/tasks/Timeline.tsx` (and `CommentComposer.tsx`), put the composer above the timeline with the "Leave a comment…" placeholder, keeping the textarea's "Add a comment" label (contracts/ui-contract.md "Task drawer"); comment drafts stay per task (spec Edge Cases)
- [X] T019 [US1] The `task` search parameter on the project views: `validateSearch` in `apps/web/src/routes/_app/workspace/$id_/p/$key/route.tsx` (shared by board, list, activity), and `openTask`/`closeTask` in `apps/web/src/lib/task-drawer.ts` (push to open with a history-state flag; back when opened in the app, replace without `task` otherwise; research R4)
- [X] T020 [US1] `apps/web/src/components/tasks/TaskDrawer.tsx` on the Base UI Drawer from `apps/web/src/components/ui/drawer.tsx`, opened from the right (research R3): modal backdrop, focus trap and return, `min(48rem, 50vw)` wide and full screen below the sidebar breakpoint, no slide or fade under reduced motion; header (task number, Archive, "Open full page" link, "Task actions" menu with "Move to parent…", "Close task"), `TaskProperties` as chips, then `TaskDetail` with an `h2`; placeholder from the cached board or list row while loading (SC-004); the not-found `status` notice and URL replace. Mount it from `apps/web/src/routes/_app/workspace/$id_/p/$key/route.tsx`
- [X] T021 [US1] Point cards in `apps/web/src/components/tasks/TaskCard.tsx`, rows in `apps/web/src/components/tasks/TaskTree.tsx` and entries in `apps/web/src/routes/_app/workspace/$id_/p/$key/activity.tsx` at `?task=` on the current view (research R4 link map): real links with that `href` for new tabs; a plain click or Enter opens in place without starting a dnd-kit drag
- [X] T022 [US1] Re-lay out the full page in `apps/web/src/routes/_app/workspace/$id_/t/$ref.tsx` (research R14, FR-007a): the breadcrumb `navigation` "Breadcrumb" ("{project}" linking to its board / "{KEY-n}"), Archive and "Task actions" in the header, the 003/004 notices above a grid with areas `head`, `props` (`TaskProperties` as the panel in a `region` "Properties", sticky about 18rem wide) and `body`; one column below the sidebar breakpoint in that DOM order; the title stays `h1`
- [X] T023 [US1] Update the web tests that click into a task and expect a `/t/` link: `apps/web/test/project-activity.test.tsx` (line 53, the Activity link's `href`) and any card or row `href` assertion in `apps/web/test/board.test.tsx` and `project-views.test.tsx`; tests that render `/t/…` directly (`task-detail`, `comments`, `timeline`, `project-live`) keep the full page and pass unchanged apart from the composer order (plan Risks)
- [X] T024 [US1] Update the e2e specs that click a card or Activity entry and then read the task: `apps/web/e2e/task-detail.spec.ts` (lines 33–34) and `comments.spec.ts` (lines 130–131) read it in the drawer; `subtasks.spec.ts` follows the new Subtasks section and adds quickstart 5b; specs that `goto('/t/…')` (`a11y`, `archive`, `comments`, `keyboard`, `live-board`, `live-comments`, `subtasks`, `timeline`) keep the full page with the title as `h1` (plan Risks)

**Checkpoint**: tasks open in the drawer from every view and on the full page from every link;
quickstart 1–7, 5a and 5b pass; 001–004 suites pass.

---

## Phase 4: User Story 2 – Add a task from the top of a column (Priority: P1) 🎯 MVP

**Goal**: "+" in each column header opens the new-task dialog; tasks are created with their
properties in one write, at the top of the column.

**Independent Test**: create from each column with every property; three in a row with "Create
more"; empty and too-long titles; discard (quickstart 8–10).

### Tests for User Story 2

- [X] T025 [P] [US2] Server tests in a new `describe("creating tasks with properties")` in `apps/server/test/routes/tasks-board.test.ts` (research R6, R10):
  - `description`, `priority`, `dueDate` and `assigneeIds` applied in one write;
  - one `task.created` record with them, per data-model.md "Change records" `task.created` (`priority`, `dueDate`, `assigneeIds`, `descriptionSet: true`, no description text);
  - `NOT_A_MEMBER` with `details.userIds` for assignees outside the workspace, nothing written; `VALIDATION_FAILED` for over 50 assignees, a bad date or a description over 50,000 characters;
  - `position: "top"` ranks before the column's first live task; `before`/`after` still win; no `position` keeps 003's bottom placement;
  - Viewers `FORBIDDEN`, archived project `PROJECT_ARCHIVED`;
  - the budget with every property set stays 4 (`expectBudget`, the literal path `POST /api/workspaces/${id}/projects/${key}/tasks` so `apps/server/test/budgets/coverage.test.ts` finds it)
- [X] T026 [P] [US2] Web tests in `apps/web/test/new-task-dialog.test.tsx`: "Add a task to {column}" opens the `dialog` "{KEY} › New task" with that column's status and focus in "Task title"; Ctrl/Cmd+Enter creates with every value and the card appears first in the column at once; "Create more" keeps status, priority, assignees and due date, clears title and description, refocuses the title, announces "{ref} created." and is remembered in `localStorage` `ppm.newTask.createMore` (data-model.md "Browser state"); "Give the task a title." and "Titles can be up to 300 characters." keep what was typed; Cancel and Escape with text ask "Discard this task?…", without text just close; no "+" for Viewers and archived projects
- [X] T027 [P] [US2] e2e `apps/web/e2e/new-task.spec.ts` (quickstart 8–10): create with every property and check the single "created this task" timeline entry; three with "Create more"; the limits; `expectOnlySameOrigin`

### Implementation for User Story 2

- [X] T028 [US2] `createTask` in `apps/server/src/repositories/tasks.ts`: optional `description`, `priority`, `dueDate`, `assigneeIds` and `position` (research R6, R10); assignee eligibility (the `json_each` subquery `setAssignees` uses) and the column's first live rank in the same context read; assignee inserts and the extended payload for data-model.md "Change records" `task.created` in the same batch; body schema in `apps/server/src/routes/tasks.ts`; regenerate client types (`pnpm --filter @ppm/server types:client`) and the OpenAPI snapshot (`pnpm --filter @ppm/server openapi:update`)
- [X] T029 [US2] `createTask` in `apps/web/src/lib/tasks.ts` with the new body, inserting the optimistic card first in the cached column when `position` is `"top"` (FR-016, research R10)
- [X] T030 [US2] `apps/web/src/components/tasks/NewTaskDialog.tsx` on the Base UI Dialog from `apps/web/src/components/ui/dialog.tsx`: heading "{KEY} › New task", title, Markdown description, `TaskProperties` chips in `local` mode, "Create more" (remembered as `localStorage` `ppm.newTask.createMore`, `"1"` when ticked and absent otherwise, per data-model.md "Browser state"), Cancel, "Create task", Ctrl/Cmd+Enter, the discard `alertdialog` via `apps/web/src/components/ui/confirm-dialog.tsx`, the "{ref} created." status message; drafts never carry to another column or project (spec Communication, Edge Cases)
- [X] T031 [US2] Replace the column's inline add field in `apps/web/src/components/tasks/Board.tsx` with a "+" button ("Add a task to {column}") in the column header opening `NewTaskDialog` with that column (FR-008), sending `position: "top"`; subtask adds in `apps/web/src/components/tasks/Subtasks.tsx` send `position: "top"` when the project shows subtasks on the board (research R10); update `apps/web/test/board.test.tsx` and `apps/web/e2e/board.spec.ts`, `keyboard.spec.ts`, `p1-journey.spec.ts` that used the inline field

**Checkpoint**: MVP, the drawer, the full page and the dialog; quickstart 1–10 (with 5a, 5b) pass.

---

## Phase 5: User Story 3 – Read the board at a glance (Priority: P2)

**Goal**: column headers with icon, name and count; quiet cards with chips, the "↗ {parent}" line
and an avatar or "?"; new projects show subtasks as cards.

**Independent Test**: create a new project with a three-level task; a board with every kind of
card, both themes, 375 px; tab onto a deep subtask's card (quickstart 11).

### Tests for User Story 3

- [X] T032 [P] [US3] Server tests in `apps/server/test/routes/tasks-board.test.ts` ("column pages" additions, research R7): a first column page carries `total` (top-level only unless the project shows subtasks; archived left out), pages with a cursor don't; the column page budget stays 3 with the count
- [X] T033 [P] [US3] Server tests in `apps/server/test/routes/projects.test.ts` (research R13): a new project returns and stores `showSubtasksOnBoard: true` (data-model.md "New-project default" `project.show_subtasks_on_board`) and records it in `project.created`'s `changes`; `PATCH` still turns it off; an existing project's value is untouched; update `describe("the board setting")` in `apps/server/test/routes/tasks-hierarchy.test.ts`, which expects hidden subtasks by default
- [X] T034 [P] [US3] Web tests in `apps/web/test/board.test.tsx` (additions): headers show the status icon, the name and "{count} tasks", adjusted on the person's own create, move and archive, refetched to the server's `total` on a live message about another person's change, and unchanged when "Load more" pages in more tasks (FR-014, US3 AC1); card chips' accessible names ("High priority", "1 of 3 done", "2 comments", due date with "Overdue", "Unassigned"); the parent line shows "↗ {parent}" for one level and "{top} › … › {parent}" deeper, the full chain as its accessible text and in place of the short form while the card is hovered or focused (research R16); top-level cards have no line

### Implementation for User Story 3

- [X] T035 [US3] `total` on the first page in `columnPage` in `apps/server/src/repositories/tasks.ts` (a `count(*)` in the same batch over `task_board_idx`, research R7) and `TaskPageSchema` in `apps/server/src/http/project-schemas.ts`; client types and OpenAPI snapshot
- [X] T036 [US3] New-project default in `createProject` in `apps/server/src/repositories/projects.ts`: insert `show_subtasks_on_board: 1` (data-model.md "New-project default" `project.show_subtasks_on_board`; the column's SQL default stays `0`) and add `showSubtasksOnBoard: true` to `project.created` (research R13, data-model.md "Change records" `project.created`); no migration. Set `showSubtasksOnBoard: false` explicitly in fixtures that assumed hidden subtasks: `apps/server/test/routes/archive.test.ts`, `comments.test.ts`, `isolation/workspace-matrix.test.ts`, and e2e `apps/web/e2e/subtasks.spec.ts` (lines 69–75), `archive.spec.ts`, `a11y.spec.ts` (plan Risks)
- [X] T037 [US3] `apps/web/src/components/tasks/ColumnHeader.tsx` (status icon by category, name, count with "{count} tasks" accessible text, the "+" from T031) and the tinted column panel (`--surface-sunken`) in `apps/web/src/components/tasks/Board.tsx`; cached totals in `apps/web/src/lib/tasks.ts` adjusted on the person's own creates, moves and archives, refetched with the column on live messages
- [X] T038 [US3] Card layout in `apps/web/src/components/tasks/TaskCard.tsx` (contracts/ui-contract.md "Board"): the parent line (`TaskPath` reworked per research R16: `ParentIcon`, short and full forms with `group-hover`/`group-focus-within`, wrapping), number, title, chips row (priority, progress, comments, due date), avatars, a stack, or the "?" placeholder at the top right, each with its accessible name
- [X] T039 [US3] e2e additions in `apps/web/e2e/board.spec.ts` (quickstart 11): a new project shows a three-level task's subtasks as cards with the right parent lines and the full chain on focus; header counts after create, move and archive; 375 px sideways scroll without widening the page

**Checkpoint**: the board reads at a glance; new projects show subtasks.

---

## Phase 6: User Story 4 – Find my way around (Priority: P2)

**Goal**: sidebar groups with the project list; project header with breadcrumb and view tabs.

**Independent Test**: collapse groups and reload; reach another project in one click from a
drawer; switch views from the tabs; phone width (quickstart 13).

- [X] T040 [P] [US4] Web tests in `apps/web/test/shell.test.tsx` (additions): Overview and Projects groups with "Collapse {group}" / "Expand {group}" and `aria-expanded`; live projects by name with the current one `aria-current="page"`, also on its tasks' full pages; "Add project" only for Members and Admins; collapsed state remembered in `localStorage` `ppm.sidebar.groups` (data-model.md "Browser state"); the project list scrolls with the account menu still visible
- [X] T041 [P] [US4] Web tests in `apps/web/test/project-views.test.tsx` (additions): `navigation` "Breadcrumb" with workspace and project; `navigation` "Views" with Board, List, Activity, Archive and Settings links, the current one `aria-current="page"`
- [X] T042 [US4] Sidebar groups and projects in `apps/web/src/components/shell/Sidebar.tsx` and `WorkspaceNav.tsx` (research R8): `projectsQuery(workspaceId)`, the current project from `$key` or from `parseTaskRef($ref)` on the full page, "Add project" opening `apps/web/src/components/projects/CreateProjectDialog.tsx`, the groups' collapsed state in `localStorage` `ppm.sidebar.groups` as `{ "overview": boolean, "projects": boolean }`, true meaning collapsed (data-model.md "Browser state"), airy spacing, muted text and the current-item pill
- [X] T043 [US4] `apps/web/src/components/projects/ProjectHeader.tsx` (breadcrumb, view tabs with icons) replacing the header in `apps/web/src/routes/_app/workspace/$id_/p/$key/route.tsx`; the project's name stays the view's `h1`
- [X] T044 [US4] e2e additions in `apps/web/e2e/shell.spec.ts`: groups remembered across reload, one click from a drawer to another project, view tabs, the phone-width sidebar drawer from 002

**Checkpoint**: navigation matches the reference.

---

## Phase 7: User Story 5 – One refined look across the app (Priority: P3)

**Goal**: every screen uses the new icons, font and quieter surfaces.

**Independent Test**: every screen in both themes with two accents; axe (quickstart 14, SC-005).

- [X] T045 [US5] Sweep the remaining screens in `apps/web/src/components/**` and `apps/web/src/routes/**` (sign-in, setup, invitation, onboarding, members, settings, profile, admin, archive, activity): lucide icons through `components/icons.tsx`, softer radii and borders; no behaviour change
- [X] T046 [US5] Reduced motion for the drawers and dialogs in `apps/web/src/components/ui/drawer.tsx` and `dialog.tsx` (`motion-reduce:` variants), with a test in a new `apps/web/test/motion.test.tsx`

**Checkpoint**: all stories done.

---

## Phase 8: Polish and cross-cutting

- [X] T047 [P] Add the task drawer (open, chip menus open), the full page (wide and 375 px), the new-task dialog and the sidebar with both groups to `apps/web/e2e/a11y.spec.ts` in both themes (SC-005); with Playwright's `reducedMotion: "reduce"`, the drawer and the dialog open with no transition or animation running (FR-020, US5 AC3)
- [X] T048 [P] Add keyboard flows to `apps/web/e2e/keyboard.spec.ts`: open a card by Enter without starting a drag, change a chip, close with Escape and focus back on the card; "+", create two with "Create more"; add and tick a subtask; the board's keyboard drag still works
- [X] T049 [P] `expectOnlySameOrigin` on every screen in a new `apps/web/e2e/same-origin.spec.ts` (SC-006)
- [X] T050 [P] Timing in `apps/web/e2e/perf-board.spec.ts`: drawer title within 0.3 s from a card and 1 s from a `?task=` link (SC-004); a created card within 0.1 s and saved within 1 s; SC-001 (open, four chips, close under 15 s) and SC-002 (three tasks with "Create more" under 60 s) as timed flows; the 10,000-task board still within 1 s with counts
- [X] T051 Run every 001–004 test, and fix only what this feature broke
- [X] T052 Run the full gates: `pnpm check`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm openapi:check`, `pnpm db:types --verify`, `pnpm test`, `pnpm --filter @ppm/server test:coverage`, `pnpm test:e2e`. Fix any failures
- [X] T053 Visual review: screenshot the board, the new-task dialog, the drawer, the full page and the sidebar in Light and Dark at 1280 px and 375 px, next to the owner's Kaneo screenshots; fix layout, spacing and state issues; report the bundle size change from `vite build`
- [X] T054 Run the quickstart scenarios and record the results in `specs/005-board-ui-refresh/quickstart.md`; scenario 12 (owner's review) and 15's screen-reader half stay open until a person does them
- [X] T055 Review: one reviewer subagent per reviewer group over the changed files (diff against `main`, untracked files included), fix the real findings, and re-run T052

---

## Dependencies and execution order

- **Setup (T001–T004)** first.
- **Foundational (T005–T008)** blocks every story: T001 → T005, T006.
- **US1 (T009–T024)** after Foundational:
  - T014 → T015 → T016 → T017, T018;
  - T019 → T020 (needs T015, T016) → T021;
  - T022 after T014–T016;
  - T023 and T024 after T021 and T022.
- **US2 (T025–T031)** after Foundational and US1's T015 (the chips):
  - T028 → T029 → T030 → T031;
  - T031's subtask `position: "top"` needs T017.
- **US3 (T032–T039)** after US2's T031, which puts "+" in the column header:
  - T035 → T037; T036 alone (server and fixtures); T038 after T021.
- **US4 (T040–T044)** after Foundational; independent of US1–US3 except T044 (needs the drawer)
  and T042's full-page highlight (needs T022).
- **US5 (T045–T046)** after US1–US4.
- **Polish (T047–T055)** after all stories.

## Parallel examples

- **Setup:** T002, T003 and T004 together, alongside T001.
- **US1 tests:** T009–T013 together.
- **US2:** T025–T027 together; server T028 alongside web T026.
- **US3:** T032–T034 together; server T035 and T036 alongside web T037 once T031 is in.
- **US4 alongside US1:** T040, T041 and T043 touch the shell and project header, not the drawer
  files.

## Implementation strategy

1. **MVP:** Setup, Foundational, US1 and US2: the drawer, the full page, the Subtasks section and
   the dialog. Validate with quickstart 1–10, 5a and 5b.
2. **Then US3 and US4:** the board's headers and cards, the new-project default, the sidebar and
   the project header (quickstart 11, 13).
3. **Then US5 and Polish:** the sweep, accessibility, the same-origin check, performance, the
   visual review against the screenshots, the quickstart and reviewers.
