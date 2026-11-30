# Implementation Plan: Labels and Workflow Templates

**Branch**: `009-labels-templates` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/009-labels-templates/spec.md`

## Summary

Feature 009 adds workspace labels on tasks and the management of workflow templates (XVI).

- **Labels:** a `label` table per workspace and a `task_label` join table. Tasks carry `labelIds`,
  read in the same query as the task; names and colours come from one cached list per workspace.
  Attach and detach are task events (R1).
- **Templates:**
  - Company, workspace and detached-project scopes on the existing `workflow_template`.
  - Defaults live in `deployment_settings` and a new `workspace_workflow` table.
  - Columns gain an icon, a fractional rank and a soft-removed state (R2–R4).
  - Template edits are versioned against concurrent editors (R7).
- **Re-mapping:** every change that moves tasks between columns writes a `column_move` work list:
  removing a column, changing a category, detaching, switching templates and linking. A worker on
  a new `ppm-workflow` queue drains it in batches of 200 tasks. Each batch keeps progress counters
  correct and writes a `task.moved` event per task (R5, R8).
- **History:** removed columns and deleted templates are soft-deleted. Timelines and activity
  return the names of the columns their entries reference (R6).
- **Live:** a new `WORKFLOW_CHANGED` project message, fanned out to linked projects by an
  announce job (R9).
- **No new dependencies.** New platform resources: the `ppm-workflow` queue and its DLQ.

## Decisions Recorded (2026-11-30)

- **Spec decisions** are in its Clarifications: workspace labels, members create them, admins
  delete; preset colours (002's accents plus neutral); admin-only workflow changes; detaching
  allowed by default.
- **`workflow.updated` isn't put in the outbox yet.** It's recorded in the audit log, and 011 (the
  plugin system) decides its delivery (R10, Complexity Tracking).
- **Audit table rebuilt** for the new actions and target types (R10).
- **`workflow_column.position` is kept as a creation slot,** and ordering moves to `rank` (R4).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001–007.

**Primary Dependencies**: as in 007. No new packages.

**Storage**: D1. Migration `0007_labels_workflows.sql` makes these changes
([data-model.md](./data-model.md)):

- new tables `label`, `task_label`, `workspace_workflow` and `column_move`;
- new columns on `workflow_template`, `workflow_column` and `deployment_settings`;
- a rebuilt `audit_log_entry`.

**Jobs**: the queue `ppm-workflow` (producer `WORKFLOW_QUEUE`, consumer in the same Worker,
concurrency 1, DLQ `ppm-workflow-dlq`). The minute cron wakes the worker when work is stale.

**Testing**: Vitest in workerd (repositories, routes, jobs, budgets, isolation, migration, bench),
Vitest in jsdom (components), and Playwright in three browsers with axe.

**Target Platform**: Cloudflare Workers (Paid plan); current Chromium, Firefox and Safari.

**Project Type**: web application; one Worker serves the SPA, the API, the queue consumers and the
scheduled handler.

**Performance Goals**:

- labels optimistic at 0.1 s and saved within 1 s;
- template edits without moves saved within 1 s;
- 10,000 tasks re-mapped within 5 minutes;
- template changes on open boards within 5 s.

**Constraints**: per-endpoint D1 budgets asserted by tests; bounded batches (XVI); WCAG 2.2 AA;
no colour-only meaning.

**Scale/Scope**:

- 27 new endpoints, 8 extended;
- new pages: Workspace → Labels, Workspace → Workflows, the template editor, Admin → Workflows;
- new parts of existing screens: the label picker, the workflow section in project settings, the
  mapping dialog, the board's moving columns.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.2.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | Queue loop for re-maps and announcements; the cron only enqueues |
| II | One D1 database | ✅ | Forward-only `0007`; each chunk is one `batch()`; no unbounded writes |
| III | One API contract | ✅ | Routes copied into 001's living contract first; OpenAPI snapshot updated |
| IV | Plugins and event hooks | Partly | `label.attached`, `label.detached` and `project.workflow_changed` go through the outbox. `workflow.updated` is audited and its delivery deferred to 011 (Complexity Tracking) |
| V | Plugin reference | N/A | 011 writes the reference; event payloads are documented in data-model.md |
| VI | Workspace isolation | ✅ | Labels and workspace templates are filtered by workspace. `task_label` inserts check that the task and label share a workspace. Company template usage shows counts only. All new endpoints are in the isolation matrix |
| VII | Identity | N/A | |
| VIII | Data model first | ✅ | A join table for labels; fractional ranks for columns; categories on every column; CHECKs on colours, kinds and the audit lists |
| IX | AI through MCP | Deferred | Every action is an endpoint (013) |
| X | Scale within one database | ✅ | `labelIds` in the task query (no N+1); `insert…select` fan-out; budgets per endpoint; a bench at 10,000 tasks |
| XI | Tests are part of done | ✅ | R13, including the counter recompute check after every re-map |
| XII | Task hierarchy | ✅ | Subtasks have their own labels; ancestor counters stay correct through re-maps, including archived subtrees (R8) |
| XIII | Communication | ✅ | Every Communication row is a catalogue key; the glossary gains Label, Workflow, Company template, Workspace template, Detached project |
| XIV | Webhooks | N/A | 012 |
| XV | Search | N/A | Labels are ready for 010's `label:` filter (`name_key`) |
| XVI | Workflow templates | ✅ | Company and workspace templates, defaults, linked projects, detaching with a lock, linking with a mapping, removal asking for a target with counts, chunked re-maps. It also emits `project.workflow_changed`; `workflow.updated` is audited (see IV) |
| XVII | Reuse before building | ✅ | Reuses fractional-indexing, dnd-kit, Base UI, `chainIds`, the change-event helpers, the audit helper, the outbox's drain-and-requeue pattern, and 006's names-from-events approach |

**Gate result: PASS** (one recorded deferral).

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| `jobs/workflow.ts` | about 200 lines | The re-map chunk and the announce pages; no library maps app-specific tasks |
| `repositories/templates.ts` | about 350 lines | Scope resolution, versioned column writes, starting re-maps |
| `repositories/labels.ts` | about 150 lines | Guarded inserts and lists |
| `packages/shared/src/workflows.ts` | about 80 lines | Presets, limits, the default mapping |
| `components/workflows/TemplateEditor.tsx` | about 300 lines | One editor for three scopes |

## Project Structure

### Documentation (this feature)

```text
specs/009-labels-templates/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R13
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-api.md      # copied into 001's living contract
│   └── ui-contract.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
packages/shared/src/
├── workflows.ts                 # presets, icons, limits, labelNameKey, defaultMapping (new)
├── projects.ts                  # CHANGE_ACTIONS gains label.*, project.workflow_changed
├── live.ts                      # WORKFLOW_CHANGED
├── errors.ts                    # new codes
└── sentences.ts                 # label and removal sentences; moved reason

apps/server/
├── wrangler.jsonc               # ppm-workflow queue + DLQ
├── migrations/0007_labels_workflows.sql      # (new)
├── src/db/types.ts              # regenerated
├── src/repositories/labels.ts   # (new)
├── src/repositories/templates.ts   # (new) scopes, editor writes, usage, defaults
├── src/repositories/workflow-moves.ts   # (new) column_move start and chunks
├── src/repositories/projects.ts # template on create, movingColumns, live columns, template info
├── src/repositories/tasks.ts    # labelIds in TASK_SELECT; refuse removed columns
├── src/repositories/timeline.ts # columns referenced by entries
├── src/repositories/audit.ts    # new actions and targets
├── src/jobs/workflow.ts         # (new) move and announce
├── src/jobs/handlers.ts         # route ppm-workflow; cron wake-up
├── src/routes/labels.ts         # (new)
├── src/routes/templates.ts      # (new) templateRoutes for workspace and admin
├── src/routes/projects.ts, tasks.ts   # extended
├── src/http/project-schemas.ts  # Column.icon, Task.labelIds, Project.template
├── src/i18n/en.json             # error sentences
└── test/                        # repositories, routes, jobs, budgets, isolation, migration, bench

apps/web/
├── src/lib/labels.ts, src/lib/workflows.ts   # queries and mutations (new)
├── src/components/labels/{LabelPicker,LabelChips,LabelsTable}.tsx   # (new)
├── src/components/workflows/{TemplateEditor,TemplateCard,MappingDialog,ColumnRow}.tsx   # (new)
├── src/routes/_app/workspace/$id/{labels,workflows,workflows.$templateId}.tsx   # (new)
├── src/routes/_app/admin/{workflows,workflows.$templateId}.tsx   # (new)
├── src/routes/_app/workspace/$id_/p/$key/settings.tsx   # workflow section
├── src/components/projects/…    # new-project workflow select
├── src/components/tasks/{TaskProperties,TaskCard,TaskTree,Board,ColumnHeader,Timeline}.tsx
├── src/components/shell/{WorkspaceNav,AdminNav}.tsx
├── src/lib/project-live.ts      # WORKFLOW_CHANGED
├── src/components/icons.tsx     # column icons
├── src/i18n/en.json
└── e2e/{labels,workflows}.spec.ts, a11y/keyboard additions

GLOSSARY.md, docs/self-hosting.md (the new queue), MANUAL.md (the workflow queue in dev),
specs/001-…/contracts/{http-api,live-channel}.md
```

**Structure Decision**: the same monorepo and Worker; no new packages or Workers.

## Phases (handed to `/speckit-tasks`)

1. **Setup:** copy the contracts into 001's living docs; wrangler queue; glossary.
2. **Foundation:**
   - shared constants, errors and live message;
   - migration `0007` with the backfill, the audit rebuild and types;
   - schema tests;
   - column `icon` and `rank` throughout the existing column reads, with live-only filters;
   - timeline `columns`.
3. **US1 label tasks (P1):** label repository and routes; `labelIds` on tasks; events and
   sentences; the picker, chips on cards and rows.
4. **US3 shape columns (P1):** the template repository with scopes and versions; workspace template
   routes; settings; the category re-map; the worker and the announce job; the Workflows page and
   the editor.
5. **US4 remove a column (P1):** the removal re-map; moving columns on the board; refused drops.
   **US1 + US3 + US4 are the MVP.**
6. **US2 manage labels (P2):** the Labels page, renaming, colours, deletion with its audit entry.
7. **US5 company templates (P2):** admin routes; the company default; Admin → Workflows.
8. **US6 choose a template (P2):** `templateId` on create; the workflow select.
9. **US7 detach, switch, link (P3):** preview and workflow routes; the lock; the mapping dialog;
   the project's own editor.
10. **Polish:**
    - the isolation matrix and budgets;
    - the bench;
    - axe and keyboard e2e;
    - docs, MANUAL and the deploy workflow;
    - the quickstart;
    - the full gates;
    - the reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| Counters drift after re-maps | Guarded per-task chain updates (R8); a recompute-and-compare helper after every re-map test and in the bench |
| A task is stranded in a removed column | Moves are refused into removed columns; the worker re-reads until the column is empty; the cron wake-up recovers lost messages; a test drags during a removal |
| Old history shows "unknown column" | Soft-deleted columns and templates; timeline `columns` from the events (R6); tests after removal, switch and linking |
| Company template fan-out is slow or costly | Paged announce job (R9); a bench at 2,000 projects; presence-based skipping noted for later |
| Concurrent editors corrupt the column order | Template `version` check in the write batch (R7) |
| A self-hoster misses the new queue | The deploy workflow creates missing queues (007); docs |
| Label names collide across Unicode case | `labelNameKey` with NFKC and lower-case; unique index on the key |

## Complexity Tracking

| Exception or deferral | Why it's needed | Simpler alternative rejected because |
|---|---|---|
| `workflow.updated` is audited, not added to `change_event` | `change_event` requires a workspace and allows only project and task subjects; company templates have neither | Rebuilding `change_event`, which notifications reference, before 011 decides how plugins consume template events would be rework |
| `workflow_column.position` is kept as an unused unique slot | Ordering moves to `rank` without rebuilding a table every task references | A rebuild under `defer_foreign_keys` risks every task row for no user-visible gain |
| One hub call per linked project for template changes | There's no workspace or template channel | A new channel type for a rare admin action isn't worth its weight yet |
