---
description: "Task list for feature 009: labels and workflow templates"
---

# Tasks: Labels and Workflow Templates

**Input**: Design documents from `/specs/009-labels-templates/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R13), data-model.md, contracts/http-api.md,
contracts/ui-contract.md, quickstart.md

**E2E dropped (owner, 2026-11-30):** "let's ditch the E2E and rely on unit tests for now". No new Playwright specs or e2e runs; the e2e parts of T024, T028, T031, T034, T037, T040, T043 and T045 are skipped, and `e2e/labels.spec.ts` (written before the decision, green in Chromium once) stays as is.

**Tests**: required. Constitution XI makes tests part of done, including every re-map kind with
the counter check (research R8). Within each story, write the tests first and see them fail. During
development, run only the new e2e specs in Chromium; the full three-browser suite runs once in the
Polish phase.

**Budgets**: each story's test task adds an `expectBudget` test for every endpoint it adds. T001
copies only the shapes; each story copies its own endpoint rows into the living contract, so the
budget coverage test stays green at every phase commit.

**Organization**: grouped by user story in priority order. US1 (label tasks), US3 (shape columns)
and US4 (remove a column) are P1 and form the MVP. US2, US5 and US6 are P2; US7 is P3.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1–US7 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 under Node 26 (MANUAL.md,
  toolchain notes); every pnpm command, workerd test and e2e run needs the sandbox off.

---

## Phase 1: Setup

**Purpose**: living contracts, platform resources, wording.

- [X] T001 [P] Copy `specs/009-labels-templates/contracts/http-api.md` into `specs/001-setup-signin-workspaces/contracts/http-api.md` under "Labels and workflows (feature 009)". Write the extended rows into 003's and 004's tables: Column `icon`, Task `labelIds`, Project `template`, `movingColumns`, TimelinePage `columns`, create budget 4, `COLUMN_REMOVING`. Add `WORKFLOW_CHANGED` to `specs/001-setup-signin-workspaces/contracts/live-channel.md` (constitution III)
- [X] T002 [P] Queue config in `apps/server/wrangler.jsonc`:
  - producer `WORKFLOW_QUEUE` → `ppm-workflow`;
  - consumer with `max_batch_size: 1`, `max_retries: 5`, `max_concurrency: 1` and `dead_letter_queue: "ppm-workflow-dlq"` (research R5);
  - declare `WORKFLOW_QUEUE` in `apps/server/src/env.ts`;
  - regenerate `worker-configuration.d.ts` with `pnpm typecheck`;
  - extend the wrangler config test in `apps/server/test/jobs/queue-e2e.test.ts`.
- [X] T003 [P] Add Label, Workflow (template), Company template, Workspace template and Detached project to `GLOSSARY.md`, with their stored names (`label`, `workflow_template`, `project_id` scope) (spec Communication)

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: constants, schema, columns with icons and ranks everywhere, and history names.

- [X] T004 [P] `packages/shared/src/workflows.ts` (new):
  - `COLOR_PRESETS`, `COLUMN_ICONS`, `DEFAULT_ICON`, the limits, `COLUMN_MOVE_KINDS`, `WORKFLOW_MOVE_CHUNK`, `WORKFLOW_MAX_CHUNKS`, `WORKFLOW_ANNOUNCE_PAGE` (data-model.md "Shared constants"; values for data-model.md `label.color`, `column_move.kind`, `workflow_column.icon`, `label.name`);
  - `labelNameKey`;
  - `defaultMapping(fromColumns, toColumns)`: same name, then same category, then first (FR-021);
  - zod schemas for label, template and column inputs;
  - export them from the package index.

  Tests in `packages/shared/test/workflows.test.ts` (NFKC and case folding, every mapping fallback).
- [X] T005 [P] Shared lists:
  - `CHANGE_ACTIONS` gains `label.attached`, `label.detached` and `project.workflow_changed` in `packages/shared/src/projects.ts`;
  - `WORKFLOW_CHANGED` in `packages/shared/src/live.ts`;
  - the new error codes and statuses in `packages/shared/src/errors.ts`, with their sentences in `apps/server/src/i18n/en.json` (contracts "New error codes").
- [X] T006 Migration `apps/server/migrations/0007_labels_workflows.sql`, applied with `pnpm db:migrate:local`, then regenerate `apps/server/src/db/types.ts` with `pnpm db:types` (plus `.kysely-codegenrc.json` overrides for the new enums):
  - tables `label`, `task_label`, `workspace_workflow` and `column_move`, with every CHECK, key and index (data-model.md `label.name`, `label.name_key`, `label.color`, `task_label` primary key, `workspace_workflow.allow_detach`, `column_move.kind`, `column_move.via`, unique `column_move (project_id, from_column_id)`);
  - new columns on `workflow_template`, `workflow_column` and `deployment_settings`, with their indexes and backfill (data-model.md `workflow_template.name_key`, `workflow_template.version`, `workflow_column.icon`, `workflow_column.rank`, `deployment_settings.default_template_id`);
  - the `audit_log_entry` rebuild with the new actions and the target types `template` and `label` (0006's pattern, copying the current CHECK lists from `sqlite_master`).
- [X] T007 Migration tests in `apps/server/test/repositories/migration-0007.test.ts`:
  - audit rows survive the rebuild, and its lists equal `AUDIT_ACTIONS` and the target types;
  - the starter is backfilled (ranks `a0`–`a2`, icons, `name_key`, company default);
  - label name keys are unique per workspace;
  - the `label.color` CHECK equals `COLOR_PRESETS`, and the `column_move.kind` CHECK equals `COLUMN_MOVE_KINDS`;
  - a second live template with the same name in one scope is refused, and one in another scope is accepted.

  Also extend `AUDIT_ACTIONS` and the target types in `apps/server/src/repositories/audit.ts`.
- [X] T008 Columns everywhere:
  - In `apps/server/src/repositories/projects.ts` (`columnsQuery`, `getProjectWithColumns`) and `apps/server/src/repositories/tasks.ts` (create, move and column-page checks, the default first column), order by `(rank, id)`, filter on `removed_at is null`, and return `icon`.
  - Moves and creates into a removed column answer `COLUMN_REMOVING`.
  - Display reads join columns by `task.column_id`; the status sort uses the column's `rank` (research R3 "Joins").
  - `moveTask`'s update also requires `status_category =` the category it read (research R8).
  - `ColumnSchema` gains `icon` in `apps/server/src/http/project-schemas.ts`.
  - Tests in `apps/server/test/repositories/columns.test.ts`, covering order by rank, a removed column hidden, and a refused move and create.
- [X] T009 History names (research R6):
  - the timeline and activity responses gain `columns` for every column ID their entries reference, read in the same batch, in `apps/server/src/repositories/timeline.ts`;
  - the web `Timeline.tsx` and `activity.tsx` merge them with the project's columns;
  - tests: a timeline after the column's template is gone still names it, and the budget stays 4.
- [X] T010 [P] Web column icons: `COLUMN_ICONS` mapped to lucide icons in `apps/web/src/components/icons.tsx`; `ColumnHeader.tsx` shows the column's icon (falling back to `StatusIcon` by category) and its preset tint through `data-accent`; component test.

*Notes: the sentences for labels, removal, linking and `project.workflow_changed` (part of T014, T026, T039) landed here, because `SENTENCES` is typed over every action. `audit-completeness.test.ts` lists the new audit actions as pending, and each story removes its own; T046 checks the list is empty. The repo-wide `pnpm i18n:check` communication check stays red until each story adds its Communication rows; T045 runs it.*

**Checkpoint**: shared, migration and column tests pass; 003–007 suites unchanged.

---

## Phase 3: User Story 1 – Label tasks (Priority: P1) 🎯 MVP

**Goal**: Members add, create and remove labels on tasks, and see them on cards, rows and the timeline.

**Independent Test**: spec US1.

- [X] T011 [US1] Tests first in `apps/server/test/routes/labels.test.ts`:
  - list, create, add and remove (no-ops when already in place);
  - `LABEL_NAME_TAKEN` across letter case and NFKC;
  - `LABEL_LIMIT` at 200 and `TASK_LABEL_LIMIT` at 20, both under concurrency;
  - Viewers forbidden; another workspace's label and task `NOT_FOUND`;
  - an archived project or workspace refused;
  - `label.attached` / `label.detached` events with name and colour;
  - `TASK_UPDATED` published;
  - no notifications for label changes;
  - `labelIds` on board pages, list pages, My tasks and the task detail.
- [X] T012 [US1] `apps/server/src/repositories/labels.ts` (new): `listLabels` (with `taskCount`), `createLabel`, `updateLabel`, `deleteLabel`, `attachLabel` and `detachLabel`, with guarded inserts and the same-workspace check (research R1; data-model.md `label.name`, `label.name_key`, `label.color`, `task_label`). Add `labelIds` to `TASK_SELECT` in `apps/server/src/repositories/tasks.ts` (and the My tasks query).
- [X] T013 [US1] `apps/server/src/routes/labels.ts` (new): the label and task-label endpoints with zod-openapi schemas, mounted in `apps/server/src/index.ts`. `labelIds` goes in the Task schema. Regenerate the OpenAPI snapshot.
- [X] T014 [P] [US1] Sentences for `label.attached` and `label.detached` in `packages/shared/src/sentences.ts`, with catalogue keys in `apps/web/src/i18n/en.json`. Shared sentence tests.
- [X] T015 [US1] Web:
  - `apps/web/src/lib/labels.ts` (new): the labels query per workspace, plus create, attach and detach as optimistic mutations;
  - `components/labels/LabelPicker.tsx` and `LabelChips.tsx` (new), per ui-contract "Labels on tasks";
  - a Labels row in `TaskProperties.tsx`;
  - chips in `TaskCard.tsx` and `TaskTree.tsx` (3 plus "+n");
  - jsdom tests for picker filtering, "Create label", the toggle, Viewer read-only and the limit message.
- [X] T016 [US1] E2E `apps/web/e2e/labels.spec.ts`: quickstart 1, with a second page seeing the label live, keyboard-only labelling and axe on the task detail (Chromium during development).

*Notes: My tasks rows don't carry `labelIds` (FR-004 names the detail, card and list row only). Cards and rows read names from the workspace's cached label list and refetch it once when a task names a label they don't know (`useTaskLabels`), so labels created by someone else show live. The isolation matrix covers the label routes already (part of T041).*

**Checkpoint**: US1 works on its own.

---

## Phase 4: User Story 3 – Shape the columns of a workflow (Priority: P1) 🎯 MVP

**Goal**: workspace Admins create templates, edit columns, set the default, and linked projects follow live.

**Independent Test**: spec US3.

- [X] T017 [US3] Tests first in `apps/server/test/routes/templates.test.ts`:
  - list and get with usage, create from a visible template, rename;
  - add, rename, recolour, icon, category, reorder (`after`) and delete-template rules;
  - `TEMPLATE_CHANGED` on a stale `version`, with `details.template`;
  - `COLUMN_LIMIT`, `TEMPLATE_LIMIT`, `TEMPLATE_NAME_TAKEN`, `TEMPLATE_IN_USE`;
  - company templates read-only through workspace routes;
  - Members read-only;
  - the workflow settings, with the default falling back to the company default;
  - the audit entries;
  - a category change crossing done creating `column_move` rows, with `usage` counts;
  - `WORKFLOW_CHANGE_RUNNING`.
- [X] T018 [US3] `apps/server/src/repositories/templates.ts` (new):
  - scope resolution: company, workspace or project, as seen from a workspace (research R3, R11);
  - list with usage; copy-create;
  - versioned writes in one batch (R7): rename, add, update and reorder columns (ranks via `rankBetween`, renumbered when needed);
  - delete with usage refusal; usage counts;
  - workflow settings;
  - audit through `auditInsert` (data-model.md `workflow_template.version`, `workflow_template.name_key`, `workflow_column.rank`, `workspace_workflow.default_template_id`).
- [X] T019 [US3] Re-map tests first in `apps/server/test/jobs/workflow.test.ts`:
  - a `category` move updates `status_category` in chunks and fixes ancestors' `descendant_done_count`, including an archived subtree and an archived project;
  - the counter recompute helper (`test/support/counters.ts`, new) matches after every scenario;
  - the worker re-enqueues after `WORKFLOW_MAX_CHUNKS`;
  - the cron wakes stale work;
  - a re-map creates zero notifications but refreshes My tasks;
  - a same-column reorder during a `category` re-map doesn't double-count;
  - the announce job pages linked projects and publishes `WORKFLOW_CHANGED`;
  - a failed enqueue is recovered by the cron.
- [X] T020 [US3] `apps/server/src/repositories/workflow-moves.ts` (new) and `apps/server/src/jobs/workflow.ts` (new). Also the fan-out in `apps/server/src/notifications/fan-out.ts` skips `task.moved` with `changes.reason`:
  - `startMoves` uses `insert…select` over linked projects (research R5);
  - `processChunk`: about 3 set-based statements per chunk, guarded on the tasks' pre-state (research R5, R8): summed ancestor deltas, `update … from json_each`, `changeEventsForTasks`;
  - the drain loop, and `announce` (R9);
  - routing in `apps/server/src/jobs/handlers.ts` by `batch.queue`, plus the cron wake-up.
- [X] T021 [US3] `apps/server/src/routes/templates.ts` (new): `templateRoutes` for the workspace scope (contracts "Workspace templates and settings"), mounted in `index.ts`. Template writes enqueue an announce, and category changes start moves. Regenerate OpenAPI.
- [X] T022 [P] [US3] Web data layer: `apps/web/src/lib/workflows.ts` (new) with template queries and mutations, conflict handling and settings. `WORKFLOW_CHANGED` handling in `apps/web/src/lib/project-live.ts`.
- [X] T023 [US3] Web screens:
  - `routes/_app/workspace/$id/workflows.tsx` and `workflows.$templateId.tsx` (new);
  - `components/workflows/{TemplateCard,TemplateEditor,ColumnRow}.tsx` (new), per ui-contract: dnd-kit sortable with keyboard and announcements, Move up and Move down, the confirmations, the conflict notice, read-only modes;
  - the "Workflows" sidebar entry in `WorkspaceNav.tsx`;
  - audit page sentences for `template.*` and `workflow.settings_changed` (`label.deleted` in US2);
  - catalogue keys;
  - jsdom tests for reordering by keyboard and buttons, the category confirmation, the conflict reload, and Member read-only.
- [X] T024 [US3] E2E in `apps/web/e2e/workflows.spec.ts`: quickstart 3 and 4 (create from Starter, add columns, reorder by keyboard, make the default, new project board, a live rename on a second page), plus axe on Workflows and the editor.

*Notes: the workflow screens were built by a delegated agent (its own reviewers ran on 5 files). The codebase has no toast primitive, so the refused-drop message uses the board's alert line. Add column opens a small Name + Category dialog; icon and colour are then set in the row. `Template` gained `movingColumns` so the editor lists columns still moving their tasks.*

**Checkpoint**: US3 works on its own; US1 still passes.

---

## Phase 5: User Story 4 – Remove a column and move its tasks (Priority: P1) 🎯 MVP

**Goal**: removing a column asks for a target, counts the tasks, and moves them in batches with history intact.

**Independent Test**: spec US4.

- [X] T025 [US4] Tests first, in `apps/server/test/jobs/workflow.test.ts` and `apps/server/test/routes/templates.test.ts`:
  - removing an empty column needs no target;
  - removing a column with tasks needs a target (`COLUMN_TARGET_REQUIRED`); `LAST_COLUMN`;
  - the column is soft-removed with `replaced_by`;
  - `movingColumns` on the project read;
  - moved tasks are appended in order to the target, with its category and counters;
  - a concurrent drag during the move strands no task and doesn't double-count;
  - drops into the removed column are refused;
  - the timeline after removal names both columns;
  - 3 projects on one template.
- [X] T026 [US4] Implement removal: delete-column in `templates.ts` starts `removed` moves. `getProjectWithColumns` returns `movingColumns` (same batch, budget 3). The column-page endpoint accepts moving columns. Add the timeline sentence for `task.moved` with `reason: removed`, in `packages/shared/src/sentences.ts`.
- [X] T027 [US4] Web:
  - the board renders moving columns before their targets (`Board.tsx`, `ColumnHeader.tsx`), with no add button, the drop-refused toast, and drags out allowed;
  - the remove-column dialog with its target select in `TemplateEditor.tsx`;
  - jsdom tests.
- [X] T028 [US4] E2E: quickstart 5 in `apps/web/e2e/workflows.spec.ts`.

*Notes: preview budget is 4, not 3 (the project's columns, then the target template; contract updated). `GET /projects/{key}` carries `template` at the top level beside `project`, not inside it. The template routes for both views come from one generic factory that reads validated input through a small typed helper, since zod-openapi's types don't follow the generic. Tests that check work in flight write `column_move` rows directly, because the real queue consumer in the test runtime can drain moves queued by earlier tests.*

**Checkpoint**: MVP (US1 + US3 + US4) complete.

---

## Phase 6: User Story 2 – Manage the workspace's labels (Priority: P2)

**Goal**: rename, recolour and delete labels from workspace settings.

- [X] T029 [US2] Tests first: delete as admin only, returning `removedFrom`, writing the `label.deleted` audit entry, removing it from every task, and keeping old timeline names; Members can rename and recolour; `taskCount` counts live tasks only. In `apps/server/test/routes/labels.test.ts`.
- [X] T030 [US2] Server: delete and rename in `labels.ts` and the routes, if they're not complete from US1; the audit entry.
- [X] T031 [US2] Web:
  - `routes/_app/workspace/$id/labels.tsx` (new) and `components/labels/LabelsTable.tsx` (new), per ui-contract: inline rename, colour menu, delete confirmation, empty state, New label;
  - the "Labels" sidebar entry;
  - jsdom tests;
  - e2e for quickstart 2 in `apps/web/e2e/labels.spec.ts`, with axe.

---

## Phase 7: User Story 5 – Company templates and the company default (Priority: P2)

**Goal**: deployment admins manage company templates in Admin.

- [X] T032 [US5] Tests first in `apps/server/test/routes/admin-templates.test.ts`:
  - deployment admin only;
  - CRUD and columns through `/admin/templates`;
  - the company default, and workspaces without their own default following it;
  - `TEMPLATE_IN_USE` with counts only (no project names from other workspaces);
  - usage with `workspaces`;
  - edits announced to projects in several workspaces.
- [X] T033 [US5] `templateRoutes` for the company scope under `/api/admin/templates`, and `PUT /api/admin/workflow-settings`, in `apps/server/src/routes/templates.ts`. Regenerate OpenAPI.
- [X] T034 [US5] Web:
  - `routes/_app/admin/workflows.tsx` and `workflows.$templateId.tsx` (new), reusing `TemplateCard` and `TemplateEditor`;
  - the "Workflows" entry in `AdminNav.tsx`;
  - "Copy to this workspace" on company cards in workspace Workflows;
  - jsdom tests;
  - e2e for quickstart 7.

---

## Phase 8: User Story 6 – Choose a template for a new project (Priority: P2)

- [X] T035 [US6] Tests first: create with `templateId` (visible templates only, another workspace's refused); the default is used when it's omitted; `project.template` in reads; budget 4.
- [X] T036 [US6] Server: `createProject` resolves the template and the default in one batch, in `apps/server/src/repositories/projects.ts`, replacing `STARTER_TEMPLATE_ID`. Add `project.template` to `ProjectSchema`.
- [X] T037 [US6] Web: a Workflow select with a column preview in the new-project form (`components/projects/…`); the "Uses the {template} workflow." line in project settings; jsdom tests; e2e step in `workflows.spec.ts`.

---

## Phase 9: User Story 7 – Detach, switch and link (Priority: P3)

- [X] T038 [US7] Tests first, in `apps/server/test/routes/project-workflow.test.ts` and `apps/server/test/jobs/workflow.test.ts`:
  - the preview's default mapping and counts;
  - detach copies the columns into a project template, re-maps with `detached`, and leaves other projects unchanged;
  - the detached template is editable through workspace routes but not renamable;
  - link and switch validate the mapping (`VALIDATION_FAILED` for incomplete or foreign columns), re-map with `linked`, and soft-delete the old project template;
  - `DETACH_LOCKED` when the lock is on; linking is still allowed;
  - `project.workflow_changed` in the activity;
  - Admin only; archived projects refused;
  - `WORKFLOW_CHANGE_RUNNING`;
  - the counters check.
- [X] T039 [US7] Server: `GET …/workflow/preview` and `POST …/workflow` in `apps/server/src/routes/projects.ts`, with the repository functions in `templates.ts` and `workflow-moves.ts`. Add the activity sentence for `project.workflow_changed` in `packages/shared/src/sentences.ts`.
- [X] T040 [US7] Web:
  - the workflow section in `routes/_app/workspace/$id_/p/$key/settings.tsx`;
  - `components/workflows/MappingDialog.tsx` (new);
  - the project's own `TemplateEditor`;
  - the lock switch on Workflows;
  - jsdom tests;
  - e2e for quickstart 6.

---

## Phase 10: Polish & Cross-Cutting Concerns

- [X] T041 [P] Isolation matrix: add every new endpoint to `apps/server/test/isolation/*` (SC-006). Budgets: an `expectBudget` test for every new endpoint, so `test/budgets/coverage.test.ts` passes.
- [X] T042 [P] Bench in `apps/server/test/bench/workflows.test.ts`: remove a column holding 10,000 tasks (with subtasks), with drain time and the counter check (SC-003, 5 minutes); rename a company template on 2,000 projects with the announce steps.
- [X] T043 [P] Keyboard and a11y e2e additions in `apps/web/e2e/keyboard.spec.ts` and `a11y.spec.ts`: the label picker, column reordering, the mapping dialog, and every new page in both themes (SC-007).
- [X] T044 [P] Docs:
  - `docs/self-hosting.md` creates `ppm-workflow` and `ppm-workflow-dlq` (the deploy workflow already creates missing queues; check it lists them);
  - `MANUAL.md` covers the workflow queue in dev and the manual wake-up.
- [X] T045 Full gates: `pnpm check`, `pnpm typecheck`, `pnpm build`, `pnpm openapi:check`, `pnpm i18n:check`, `pnpm test`, then the full `pnpm test:e2e` in three browsers; fix failures.
- [X] T046 Reviewers: group the changed files by reviewer (per the owner's CLAUDE.md) and run them in parallel, giving each its files' diffs and the requirements they touch. Fix real issues and list the skipped ones.
- [X] T047 Walk through the quickstart scenarios that automation doesn't cover; record the results.

---

*Polish notes:*
- *T043: keyboard paths (label picker, column reorder by keyboard and buttons, mapping dialog) are covered by jsdom tests; the axe and e2e parts are skipped (E2E dropped).*
- *T045: `pnpm check`, `typecheck`, `build`, `openapi:check` and `i18n:check` (communication tables included) are green; `pnpm test`: 106 shared, 631 web and 658 server tests pass. No e2e run.*
- *T046: eight server reviewers (workflow-moves, templates, project-workflow, labels, tasks, migration, jobs, routes); the two web agents ran their own reviewers on their files. Fixed in `f57d533`: duplicate move events under concurrent workers, stale-mapping workflow changes (versions pinned), workspace viewers seeing deployment-wide company usage, target column re-checked at write, lost WORKFLOW_CHANGED on a failed chunk, label refusal codes, the double label-delete audit, the default-vs-delete race, no-op edits, the base-62 rank backfill. Accepted: a same-millisecond duplicate label event by one person, a slightly low `removedFrom` under a concurrent add, an audit row for an unchanged settings save, and rank ties (broken by id) when a drag lands during a move.*
- *T047: every quickstart scenario is covered by automated tests: 1–2 in `test/routes/labels.test.ts`, `test/labels.test.tsx`, `test/labels-page.test.tsx`; 3–5 and 8 in `test/routes/templates.test.ts`, `test/jobs/workflow.test.ts`, `test/workflows.test.tsx`; 6 in `test/routes/project-workflow.test.ts`, `test/project-workflow.test.tsx`; 7 in `test/routes/admin-templates.test.ts`, `test/admin-workflows.test.tsx`.*

## Dependencies & Execution Order

- **Setup (T001–T003):** no dependencies; all [P].
- **Foundational (T004–T010):** T004 and T005 first, then T006 → T007, then T008 and T009. T010 is
  independent. These block every story.
- **US1 (T011–T016):** after Foundational.
- **US3 (T017–T024):** after Foundational. T017 → T018; T019 → T020 (needs T018); T021 needs T018
  and T020; T022 → T023 → T024.
- **US4 (T025–T028):** after US3 (the moves worker and the editor).
- **US2 (T029–T031):** after US1.
- **US5 (T032–T034):** after US3.
- **US6 (T035–T037):** after US3 (visible templates and defaults).
- **US7 (T038–T040):** after US4 and US6.
- **Polish (T041–T047):** after the stories it covers; T045 → T046 → T047.

## Parallel Examples

- Setup: T001–T003 together.
- Foundational: T004, T005 and T010 together.
- US1: T014 alongside T012 and T013.
- US3: T022 alongside T018–T021.
- Polish: T041–T044 together.

## Implementation Strategy

1. **MVP:** Setup, Foundational, US1, US3, US4. Stop and validate: label a task; create a template,
   make it the default, and remove a column with tasks.
2. **Increment:** US2, US5, US6, then US7.
3. **Commits:** one commit per phase (`feat(009): …`).
4. **Before Done:** T045–T047, with the full three-browser e2e suite.
