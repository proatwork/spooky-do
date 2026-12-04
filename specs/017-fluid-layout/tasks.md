---
description: "Task list for feature 017: Fluid Layout"
---

# Tasks: Fluid Layout

**Input**: Design documents from `/specs/017-fluid-layout/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ui-contract.md, quickstart.md

**Tests**: One jsdom class assertion per changed page, in the existing test files (research R6).
Widths, sideways scroll and column counts can't be measured in jsdom; they are checked by hand
(quickstart.md). No new e2e (plan Complexity Tracking).

**Paths**: all relative to the repo root. `$id` and `$id_` are literal TanStack Router folder names.

## Phase 1: Setup

None. No dependency, config or scaffolding change.

## Phase 2: Foundational

None. Each story touches its own files.

---

## Phase 3: User Story 1 — The main column uses the full window width (Priority: P1) 🎯 MVP

**Goal**: `main#content` fills the space right of the sidebar with no max width; the full task
page keeps today's 72rem, aligned to the sidebar (FR-001–FR-003, FR-005a; contracts/ui-contract.md).

**Independent Test**: At 2560 px, a project board's main column ends 2rem from the window edge
and shows about 7 columns; the full task page is at most 1152 px wide and starts next to the
sidebar (quickstart steps 4–6).

- [X] T001 [P] [US1] Add a test in `apps/web/test/shell.test.tsx` (next to "has exactly one navigation landmark…") that `main#content` has no class starting with `max-w-` and no `mx-auto`
- [X] T002 [P] [US1] Add a test in `apps/web/test/task-full-page.test.tsx` ("the task's full page" block) that the route's outer wrapper has `max-w-[72rem]` and no `mx-auto`
- [X] T003 [US1] In `apps/web/src/components/shell/AppShell.tsx` (`<main id="content">`), remove `mx-auto` and `max-w-[72rem]`; keep `w-full min-w-0 px-4 py-6 outline-none md:px-8 md:py-8` (research R1)
- [X] T004 [US1] In `apps/web/src/routes/_app/workspace/$id_/t/$ref.tsx`, add `w-full max-w-[72rem]` to the outer `flex flex-col gap-5` wrapper, no `mx-auto` (research R4). Use the literal only here; if it ends up in a second file, name it as a constant
- [X] T005 [US1] Run `pnpm --filter @ppm/web test shell task-full-page`; T001 and T002 pass

**Checkpoint**: Shell is fluid; board shows more columns; task page unchanged in width.

---

## Phase 4: User Story 2 — List pages also use the full width (Priority: P2)

**Goal**: Inbox, My tasks and Search results fill the main column (FR-004; research R2).

**Independent Test**: At 2560 px, each of the three pages' content fills the main column
(quickstart step 4).

- [X] T006 [P] [US2] Add a test in `apps/web/test/inbox.test.tsx` that the inbox page wrapper has no `max-w-` class
- [X] T007 [P] [US2] Add a test in `apps/web/test/my-tasks-and-settings.test.tsx` ("my tasks page" block) that the page wrapper has no `max-w-` class
- [X] T008 [P] [US2] Add a test in `apps/web/test/search.test.tsx` that the Search results page wrapper has no `max-w-` class and no `mx-auto`
- [X] T009 [P] [US2] In `apps/web/src/routes/_app/inbox.tsx`, remove `max-w-3xl` from the page wrapper
- [X] T010 [P] [US2] In `apps/web/src/routes/_app/workspace/$id/my-tasks.tsx`, remove `max-w-4xl` from the page wrapper
- [X] T011 [P] [US2] In `apps/web/src/routes/_app/search.tsx`, remove `mx-auto` and `max-w-3xl` from the page wrapper; keep its `p-4` (out of scope, plan "Noted")
- [X] T012 [US2] Run `pnpm --filter @ppm/web test inbox my-tasks-and-settings search`; T006–T008 pass

**Checkpoint**: All four width rules in contracts/ui-contract.md for pages inside the shell hold.

---

## Phase 5: Polish & Cross-Cutting

- [X] T013 Run `pnpm format`, then `pnpm check`, `pnpm typecheck` and the full `pnpm --filter @ppm/web test`; fix what fails
- [X] T014 Grep `apps/web/src` for `max-w-` and confirm only the caps listed in research R3 and the task page's remain (FR-005, FR-006)
- [X] T015 Manual browser check per `specs/017-fluid-layout/quickstart.md` steps 1–8 at 375, 768, 1280 and 2560 px (needs the sandbox off for `pnpm dev`); record results in the final report
- [X] T016 Run one `reviewer` subagent over the diff (all files are `.tsx`) against spec FR-001–FR-007 and contracts/ui-contract.md; fix real issues


## Phase 6: Follow-up — wider board columns from 1920 px (FR-008, research R5a)

- [X] T017 Add a test in `apps/web/test/board.test.tsx` that a board column has `w-72` and `3xl:w-88`
- [X] T018 Add `--breakpoint-3xl: 120rem` to `@theme` in `apps/web/src/styles.css` and `3xl:w-88` to the column in `apps/web/src/components/tasks/Board.tsx`
- [X] T019 Re-run format, check, typecheck, web tests; browser-check column width at 1919 and 1920 px

---

## Dependencies & Execution Order

- US1 and US2 are independent: different files, no shared code. Either can ship alone.
- Within each story: tests first (they fail), then the change, then the run task.
- Phase 5 runs after both stories.

## Parallel Opportunities

- US1: T001 ∥ T002 (different test files); T003 and T004 touch different files but are small
  enough to do in sequence.
- US2: T006 ∥ T007 ∥ T008, then T009 ∥ T010 ∥ T011.
- US1 and US2 phases can run side by side.

## Implementation Strategy

- **MVP**: Phase 3 (US1). One class change in the shell delivers the request on the board and
  most pages.
- **Then**: Phase 4 (US2) so the three list pages stop looking narrow.
- **Finish**: Phase 5 checks, manual browser pass, review.
