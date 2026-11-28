# Implementation Plan: Board and Task UI Refresh

**Branch**: `005-board-ui-refresh` | **Date**: 2026-11-28 (replanned the same day after the
second clarification session) | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-board-ui-refresh/spec.md`

## Summary

Feature 005 gives the board, task and navigation screens Kaneo's layout and interaction, from the
owner's screenshots:

- **Task drawer.** Clicking a card, a list row or an Activity entry opens the task in a modal
  drawer from the right over that view. The open task is a `?task=` search parameter on the
  project's views (research R3, R4). The drawer has a chip bar for status, priority, assignees and
  due date (R5).
- **Task full page.** Task links (`/workspace/{id}/t/{KEY-n}`), the drawer's expand button,
  ancestor links and subtask titles open the task's own page, laid out like Kaneo's: a main column
  and a "Properties" panel on the right (R14). Drawer and page share one task body, so every
  feature 003 and 004 behaviour lives in one place (R5).
- **Subtasks section.** Kaneo's "Subtasks {done}/{total}" header with "+", an inline field with
  "Add" and "Cancel", and rows with a done checkbox, status icon, title and avatar (R15).
- **New-task dialog.** It opens from a "+" in each column header and creates the task with all its
  properties in one write, at the top of the column (R6, R10).
- **Board, header and sidebar.** Column headers show icon, name and count; the count comes with
  each column's first page, inside the same batch (R7). Cards get quieter chips, and subtask cards
  a "↗ {parent}" line (R16). New projects show subtasks on the board (R13). A project header holds
  a breadcrumb and view tabs. The sidebar gets Overview and Projects groups (R8).
- **Visual system.** lucide icons and the Geist typeface, both approved new dependencies, served
  by the deployment itself; quieter tokens under 002's contrast tests (R1, R2, R9).

## Decisions Recorded (2026-11-28)

- **The owner's clarifications:**
  - cards, list rows and Activity entries open the drawer; task links, expand, ancestors and
    subtask titles open the full page;
  - the drawer is modal and dims what's behind it;
  - "Create more" keeps status, priority, assignees and due date;
  - new tasks go to the top of the column;
  - new projects show subtasks as cards; existing projects keep their setting;
  - subtask cards show "↗ {parent}" (short chain when deeper, full chain on hover);
  - the Subtasks header's "{done}/{total}" counts all descendants, as the card's progress does
    (constitution XII; owner, 2026-11-28).
- **Three additive API changes, budgets unchanged.** Creating a task takes its properties (R6), a
  column's first page returns `total` (R7), and a new project starts with
  `showSubtasksOnBoard: true` (R13). The spec's assumptions already say so.
- **No Geist Mono:** task numbers and code keep the system monospace font (owner, 2026-11-28).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001–004.

**Primary Dependencies**:

- As in 004: React 19, TanStack Router and Query, Tailwind 4, Base UI 1.9, i18next, Hono with
  `@hono/zod-openapi`, Kysely, markdown-it, dnd-kit.
- New, owner-approved 2026-11-28:
  - `lucide-react` 1.77.0 (ISC);
  - `@fontsource-variable/geist` 5.3.0 (OFL-1.1).

**Storage**: D1, unchanged (no migration). Browser: `ppm.sidebar.groups`,
`ppm.newTask.createMore` ([data-model.md](./data-model.md)).

**Testing**: Vitest in workerd for the server, Vitest in jsdom for the web app, Playwright in three
browsers, axe; as in 004.

**Target Platform**: Cloudflare Workers; current Chromium, Firefox and Safari, 320 px and up.

**Project Type**: web application; one Worker serves the SPA and the API.

**Performance Goals**:

- the drawer shows a task's title and properties within 0.3 s from a card on screen, and 1 s from
  a link;
- a created task shows within 0.1 s (optimistic) and saves within 1 s;
- the 10,000-task board still shows its first tasks within 1 s.

**Constraints**:

- create keeps its budget of 4, a column page its budget of 3 (counts included), project create
  its existing budget;
- no request to any site other than the deployment;
- WCAG 2.2 AA with 002's contrast targets in both themes and every accent;
- reduced motion respected.

**Scale/Scope**:

- the defined sizes of 003 and 004;
- 3 changed endpoints, no new ones;
- about 7 new or reworked components;
- every screen gets the new icons and font.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.0.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | Fonts and icons ship as static assets of the SPA, served by the Worker's asset binding; nothing new at runtime |
| II | One D1 database | ✅ | No schema change; create stays one `batch()`; the new-project default is the insert's value, not a migration (R13) |
| III | One API contract | ✅ | Three additive changes to existing `@hono/zod-openapi` routes, copied into 001's living contract first; OpenAPI snapshot updated; no second way to create a task |
| IV | Plugins and event hooks | ✅ | Creating with properties records one `task.created` with them, in the same batch (R6); `project.created` records the board setting (R13) |
| V | Plugin reference | ✅ | Both extended payloads are documented in data-model.md |
| VI | Workspace isolation | ✅ | Assignees on create are checked against the workspace in the context read; `total` uses the page's scoped filter; the isolation matrix already covers all three routes |
| VII | Identity | ✅ | No change |
| VIII | Data model first | ✅ | No new data; the open task lives in the URL, two preferences in the browser |
| IX | AI through MCP | N/A | No new actions |
| X | Scale within one database | ✅ | Counts in the existing batch over `task_board_idx`; budgets unchanged and asserted; 10,000-task e2e kept |
| XI | Tests are part of done | ✅ | Research R12 |
| XII | Task hierarchy | ✅ | Drawer and full page show "↗ Subtask of {parent}" and the full ancestor path, each ancestor a link to its full page; subtasks are added inside the parent at any level; ticking a parent done keeps 003's confirmation (R15); cards show the short chain, with the full chain on hover **and focus**, which also closes 003's gap where `TaskPath` showed it only on hover through `title` (R16) |
| XIII | Communication | ✅ | Every Communication row becomes a catalogue key checked by `i18n:check`; glossary gains "Task drawer" |
| XIV | Webhooks | N/A | |
| XV | Search | N/A | The search box is out of scope (spec) |
| XVI | Workflow templates | ✅ | Column headers, status chips and the subtask checkbox read the project's template columns and their categories (R15) |
| XVII | Reuse before building | ✅ | Base UI Drawer, Dialog, Menu and Popover; a native checkbox for subtask rows; existing PeoplePicker, DatePicker, markdown editor, `useCompleteParentGuard` and `TaskPath`; lucide and Fontsource instead of hand-drawn icons and hand-copied fonts. New dependencies approved by the owner. |
| Platform | Constraints | ✅ | No new secrets, bindings or settings |

**Gate result: PASS.** No exceptions.

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| `components/tasks/TaskProperties.tsx` | about 180 lines | Product UI: one set of property editors in two layouts, chips and panel, from Base UI Menu and Popover and the existing pickers (R5, R14) |
| `components/tasks/NewTaskDialog.tsx` | about 180 lines | Product UI on Base UI Dialog (R6) |
| `components/tasks/TaskDrawer.tsx` | about 120 lines | Product UI on Base UI Drawer around the shared task body (R3, R5) |
| `components/tasks/Subtasks.tsx` | about 200 lines (from 124) | Product UI: Kaneo's section, reusing `moveTask` and the completion guard (R15) |

No general-purpose module is hand-written.

## Project Structure

### Documentation (this feature)

```text
specs/005-board-ui-refresh/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R16
├── data-model.md        # no schema change; payloads, new-project default, browser state
├── quickstart.md        # validation scenarios
├── contracts/
│   ├── http-api.md      # three additive endpoint changes, copied into 001's living contract
│   └── ui-contract.md   # routes, link map, names, components
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
apps/server/src/
├── repositories/tasks.ts             # createTask: properties, assignees, position; columnPage total
├── repositories/projects.ts          # createProject: subtasks shown on the board (R13)
├── routes/tasks.ts                   # request and response schemas
├── http/project-schemas.ts           # TaskPage total
└── test/                             # create-with-properties, totals, budgets, the new default

apps/web/src/
├── main.tsx, styles.css              # Geist imports, tokens, radii
├── components/icons.tsx              # lucide re-exports
├── components/shell/Sidebar.tsx, WorkspaceNav.tsx       # groups, projects
├── components/projects/ProjectHeader.tsx                # (new) breadcrumb, view tabs
├── components/tasks/Board.tsx, TaskCard.tsx, TaskTree.tsx  # links to ?task=; card chips, ↗ line
├── components/tasks/ColumnHeader.tsx                    # (new)
├── components/tasks/NewTaskDialog.tsx                   # (new)
├── components/tasks/TaskDetail.tsx                      # shared task body for drawer and page
├── components/tasks/TaskProperties.tsx                  # (new) chips and panel layouts
├── components/tasks/TaskDrawer.tsx                      # (new) drawer shell around TaskDetail
├── components/tasks/Subtasks.tsx, Timeline.tsx          # Kaneo's section; composer above timeline
├── lib/task-surface.ts                                  # (new) task + project queries, access,
│                                                        #   live and not-found, from t/$ref.tsx
├── routes/_app/workspace/$id_/p/$key/{route,board,list,activity}.tsx   # ?task= search param
├── routes/_app/workspace/$id_/t/$ref.tsx                # the full page (R14)
├── lib/tasks.ts                      # createTask body, totals in the cache
├── i18n/en.json                      # Communication rows
└── test/, e2e/
```

**Structure Decision**: the same monorepo; no new packages, Workers or bindings.

## Phases (handed to `/speckit-tasks`)

1. **Foundation:**
   - install the two approved packages;
   - icons re-exported under the existing names;
   - Geist and tokens in `styles.css`, with contrast tests updated;
   - catalogue keys and glossary;
   - copy the three API changes into 001's contract.
2. **User Story 1, drawer, full page and subtasks (P1):**
   - `lib/task-surface.ts` extracted from the task route; `TaskDetail` as the shared body;
     `TaskProperties` in both layouts;
   - the `?task=` search param on project views; `TaskDrawer`, focus return, Back, the not-found
     notice in place of the drawer; card, list-row and Activity links moved to `?task=`;
   - the full page re-laid out (breadcrumb, main column, Properties panel, phone order); the
     expand button;
   - the Subtasks section (R15);
   - e2e that click a card or Activity entry and then read the task move onto the drawer; specs
     that `goto('/t/…')` keep the page (R12).
3. **User Story 2, the new-task dialog (P1):** create with properties and `position` on the
   server; `NewTaskDialog`, "+" in column headers, "Create more". **US1 and US2 are the MVP.**
4. **User Story 3, the board (P2):** column `total`, `ColumnHeader`, card chips and avatars, the
   "↗ {parent}" line (R16); the new-project default (R13) with the tests that assumed hidden
   subtasks.
5. **User Story 4, navigation (P2):** sidebar groups and projects; `ProjectHeader`.
6. **User Story 5, look (P3):** remaining screens' icons and spacing; reduced motion.
7. **Polish:**
   - axe on the drawer, the full page and the dialog, and keyboard flows;
   - the no-outside-request check;
   - 10,000-task performance;
   - visual review against the screenshots, the quickstart run and reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| New projects showing subtasks changes what board-facing tests see: more cards and different `total`s | Fixtures that assumed hidden subtasks set `showSubtasksOnBoard: false` explicitly. Known users: server `tasks-hierarchy.test.ts` ("the board setting" expects `["Top"]` by default), `archive.test.ts`, `comments.test.ts`, `isolation/workspace-matrix.test.ts`; e2e `subtasks.spec.ts` (lines 69–75 tick the setting on), `archive.spec.ts`, `a11y.spec.ts`. The web unit fixture already sets `false`. The full suite gates the phase |
| Opening tasks in a drawer breaks 003/004 tests that click into a task | Tests that click a card, row or Activity entry and then assert a `/t/` URL or read the task move onto the drawer: e2e `task-detail.spec.ts:33–34` and `comments.spec.ts:130–131`, web `project-activity.test.tsx:53` (the Activity link's `href`). Tests that open `/t/…` directly (e2e `a11y`, `archive`, `comments`, `keyboard`, `live-board`, `live-comments`, `subtasks`, `timeline`; web `comments`, `project-live`, `task-detail`, `timeline`) keep the full page with the title still `h1`. `subtasks.test.tsx` and `subtasks.spec.ts` change with the new Subtasks section (R15) |
| One body in two shells drifts (a section shown in the drawer but not the page) | `TaskDetail` is the only body; drawer and page differ only in shell, heading level and `TaskProperties` layout; one web test renders both and compares the sections |
| The font changes text widths and wraps, shifting layouts and contrast-checked areas | Visual review at 375 and 1280 px in both themes; axe and contrast tests in CI |
| Counting a column on every first page slows big boards | Count rides the existing batch over the board index; the 10,000-task e2e asserts the 1 s target |
| A modal drawer conflicts with dnd-kit drags on the board behind | Drags happen only with the drawer closed; tests open a card by click and by keyboard without starting a drag |
| Bundle size grows with icons and fonts | Per-icon imports; one variable font file per face; the build reports sizes in review |

## Complexity Tracking

None. The Constitution Check has no exceptions.
