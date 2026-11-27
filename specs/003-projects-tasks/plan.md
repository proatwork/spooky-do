# Implementation Plan: Projects and Tasks

**Branch**: `003-projects-tasks` | **Date**: 2026-11-27 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-projects-tasks/spec.md`

## Summary

Feature 003 adds projects and tasks inside a workspace: projects with a fixed key, tasks numbered
`KEY-n`, a board whose columns come from the starter workflow template, a list view that shows
tasks as a tree, a task detail edited in place, subtasks nested up to 5 levels (constitution XII),
archive and restore, and live updates through a per-project Durable Object hub. Five new D1
tables hold it. Ordering uses fractional ranks, so moving a card writes one row. Progress counts
are kept on each task so the board needs no subtree query per card. Every write records a change
event in the same atomic batch, the outbox later features (plugins, webhooks, activity feed)
build on. Hierarchy rules are enforced inside the write itself, so concurrent moves can't create a
cycle or a sixth level.

## Decisions Recorded (2026-11-27)

- **Dependencies approved by the owner:** `@dnd-kit/core` and `@dnd-kit/sortable` (board and list
  drag and drop with keyboard and touch), `markdown-it` (descriptions, raw HTML off), and
  `fractional-indexing` (rank keys). Each is pinned exactly, at least 7 days old (research R12).
- **Budgets amended in the spec:** writes cost one read more than first estimated (research R2).
- **View preference lives in the browser,** not on the server; the spec was amended (research
  R10).
- **No search index yet:** the search feature creates and backfills it (research R11).
- **Change-event actions aren't a `CHECK`:** the list grows with every feature, and SQLite can't
  alter a `CHECK` without rebuilding the table (research R8, Complexity Tracking).
- **Project archiving isn't in the audit log:** that would need rebuilding `audit_log_entry`;
  change events record it (research R8).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001 and 002.

**Primary Dependencies**: as in 002 (React 19, TanStack Router and Query, Tailwind 4, Base UI
1.9, i18next, Hono with `@hono/zod-openapi`, better-auth, Kysely), plus the three approved
packages above.

**Storage**: D1. Migration `0003_projects_tasks.sql` adds `workflow_template`, `workflow_column`,
`project`, `task`, `task_assignee` and `change_event`, and seeds the starter template
([data-model.md](./data-model.md)). The browser keeps the view preference in `localStorage`.

**Testing**: Vitest in workerd for the server, Vitest in jsdom for the web app, Playwright in
Chromium, Firefox and WebKit, axe in Chromium and WebKit, all as in 002.

**Target Platform**: Cloudflare Workers; current Chromium, Firefox and Safari, 320 px and up.

**Project Type**: web application; one Worker serves the SPA and the API.

**Performance Goals** (spec Performance and Query Budget):

- the first tasks of a 10,000-task project's board or list within 1 second;
- a person's own change visible within 0.1 seconds (optimistic update);
- others' changes within 5 seconds (live hub).

**Constraints**:

- per-endpoint D1 budgets from the spec, asserted by tests;
- the ancestor chain and the subtree each in one query;
- every write together with its change event in one `batch()`;
- WCAG 2.2 AA;
- no new runtime dependencies beyond the three approved.

**Scale/Scope**:

- 10,000 tasks per project, 100 projects per workspace, 50 people watching one project;
- about 10 new screens and panels, about 6 new shared components, and 17 endpoints.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.0.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | D1, a Durable Object hub with WebSocket Hibernation, no Node-only code. The hub holds no data of record. |
| II | One D1 database | ✅ | Six new tables in the same database, by a forward-only migration. Multi-row writes use `batch()`. |
| III | One API contract | ✅ | Every endpoint is a `@hono/zod-openapi` route. The 003 rows are copied into 001's living `http-api.md` as the first implementation task, and the OpenAPI snapshot is updated. |
| IV | Plugins and event hooks | ✅ (outbox only) | Each write inserts its `change_event` in the same `batch()`, with a per-subject sequence and an ID usable as the idempotency key. The dispatcher, queues and plugins come with the plugin feature. |
| V | Plugin reference | ✅ | The change-event shape is documented in data-model.md for the future reference. |
| VI | Workspace isolation | ✅ | Every query filters by the scope's workspace; `task.workspace_id` is denormalised for it. The isolation matrix test gains every new endpoint. |
| VII | Identity and sign-in | ✅ | No change; 001's session middleware and roles. |
| VIII | Data model first | ✅ with one exception | Join table for assignees (multiple from day one); fractional ranks; status categories on every column; epoch-ms timestamps; app-generated text IDs; soft delete. Attribution through `change_event.actor_id` and `via`. **Exception:** `change_event.action` has no `CHECK` (Complexity Tracking). **Reading of "moving a task writes one row":** a reorder, or a move between columns of the same category, writes one row. A move that changes done-ness also updates at most 4 ancestors' progress counters in the same batch (research R6). |
| IX | AI through MCP | Deferred | MCP tools must cover the whole API; the MCP feature adds them. Every action is already an API endpoint. |
| X | Scale within one database | ✅ | Spec states the size and per-endpoint budgets; a per-project Durable Object hub; the acting session gets no echo; paged columns; indexes for every hot query. |
| XI | Tests are part of done | ✅ | Research R16: budgets, isolation, hierarchy races, numbering under concurrency, counters, change events, UI, e2e in three browsers, axe, 10,000-task performance. |
| XII | Task hierarchy | ✅ | `parent_id` as the only source of truth, depth ≤ 5 enforced in the write, no cycles, same project, one query for ancestors and one for the subtree, `parentId` and `ancestors` in responses, `task.reparented`, breadcrumb, short path, tree list, per-project board setting, progress over all descendants, confirmation before completing a parent, subtree archive and restore. |
| XIII | Communication | ✅ | The spec's Communication table becomes catalogue keys, checked by `i18n:check` (fixed in this branch to stop placeholder-only values matching everything). Glossary entries for the new terms. |
| XIV | Outbound webhooks | N/A | Comes as a plugin on the outbox. |
| XV | Search | Deferred | The filter box in every project view and global search come with the search feature (spec Assumptions). No FTS table yet (research R11). |
| XVI | Workflow templates | Partly | Projects link to a template and use its columns; the editable starter template is seeded. Managing templates, defaults per workspace and detaching come later. |
| XVII | Reuse before building | ✅ | Three small, approved dependencies instead of hand-built drag and drop, Markdown rendering and rank keys. Custom modules are listed below. |
| Platform | Constraints | ✅ | No new secrets or settings. |

**Gate result: PASS**, with the exception and deferrals recorded in Complexity Tracking.

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| Hierarchy writes (`repositories/hierarchy.ts`) | about 150 lines | Domain logic: recursive guards inside the write, depth and counter updates |
| `ProjectHub` Durable Object | about 60 lines | Same pattern as 001's `UserChannel` |
| Change-event writer (`repositories/change-events.ts`) | about 40 lines | Builds the outbox row and sequence subquery for any write |
| Live cache patcher (`lib/project-live.ts`) | about 120 lines | Applies hub messages to TanStack Query's cache |
| Inline editors (`components/ui/inline-*.tsx`) | about 5 thin files | Styling and save/revert behaviour over native controls and Base UI |

## Project Structure

### Documentation (this feature)

```text
specs/003-projects-tasks/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R16
├── data-model.md        # six tables, browser state, transitions
├── quickstart.md        # validation scenarios
├── contracts/
│   ├── http-api.md      # endpoints and errors, copied into 001's living contract
│   ├── live-channel.md  # project hub, copied into 001's live-channel.md
│   └── ui-contract.md   # routes, landmarks, names, components
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
packages/shared/src/
├── projects.ts                        # key rules, priorities, status categories, actions (new)
└── rank.ts                            # wraps fractional-indexing with (rank, id) tie-breaks (new)

apps/server/
├── migrations/0003_projects_tasks.sql # six tables, indexes, starter template seed (new)
├── src/db/types.ts                    # regenerated
├── src/repositories/
│   ├── projects.ts, tasks.ts          # scoped reads and batched writes (new)
│   ├── hierarchy.ts                   # recursive guards, depth and counter updates (new)
│   └── change-events.ts               # outbox rows (new)
├── src/routes/projects.ts, tasks.ts   # zod-openapi routes (new)
├── src/live/ProjectHub.ts, publish.ts # Durable Object and post-commit publish (new)
├── src/routes/ws.ts                   # adds /ws/project/{workspaceId}/{projectId}
├── wrangler.jsonc                     # PROJECT_HUB binding and DO migration
└── test/                              # routes, budgets, isolation, hierarchy races, live

apps/web/src/
├── routes/_app/workspace/$id/index.tsx            # project list replaces the empty state
├── routes/_app/workspace/$id/p/$key/*.tsx         # board, list, archive, settings (new)
├── routes/_app/workspace/$id/t/$ref.tsx           # task page (new)
├── components/projects/*, components/tasks/*      # board, list tree, cards, detail (new)
├── components/ui/                                 # inline editors, pickers, breadcrumb, progress
├── components/shell/Sidebar.tsx                   # project list under the workspace pages
├── lib/projects.ts, lib/tasks.ts, lib/project-live.ts
├── i18n/en.json                                   # Communication rows
└── test/, e2e/                                    # unit and end-to-end tests
```

**Structure Decision**: the same monorepo as 001 and 002; no new packages or Workers. One new
Durable Object class (`ProjectHub`) in the existing Worker.

## Phases (handed to `/speckit-tasks`)

1. **Foundation:**
   - copy the contract rows into 001's living contracts;
   - install the three approved dependencies, pinned;
   - shared constants and rank helpers with tests;
   - migration `0003`, codegen overrides and regenerated types;
   - the change-event writer;
   - error codes and catalogue sentences.
2. **User Story 1, the board (P1):**
   - project routes;
   - task create and move with ranks and numbers;
   - column pages;
   - the workspace home's project list and the sidebar list;
   - the board with dnd-kit and keyboard moves.
3. **User Story 2, the task detail (P1):**
   - get and patch, assignees;
   - task links through sign-in;
   - inline editors with revert;
   - cards showing assignees, priority and overdue.

   **US1 and US2 together are the MVP.**
4. **User Story 3, subtasks (P2):**
   - hierarchy writes with in-write guards and counters;
   - reparent;
   - breadcrumb and short path;
   - list tree;
   - the board setting;
   - the done-with-open-subtasks confirmation.
5. **User Story 4, finding things (P2):** list view sorting, remembered view, sidebar current
   project.
6. **User Story 5, archive (P3):** subtree archive and restore, the project archive page, project
   archiving for admins, read-only banners.
7. **User Story 6, live (P3):**
   - `ProjectHub`, publishing after each write;
   - the client socket and cache patching;
   - the "archived while open" notice.
8. **Polish:**
   - isolation matrix, performance e2e at 10,000 tasks, axe on the new screens;
   - glossary, docs;
   - quickstart run, reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| Recursive guards inside one `UPDATE` are hard to get right, and a race could still slip through | A test runs two conflicting re-parent batches together and asserts the hierarchy stays valid. The guard's `changes = 0` path re-reads to report the right error. |
| Progress counters drift from the truth after some write path forgets them | One repository function owns every counter update. A test recomputes counters from scratch after a random sequence of operations and compares. |
| Board performance at 10,000 tasks in jsdom tests doesn't reflect the browser | The SC-002 check is an e2e test against a seeded 10,000-task project. |
| dnd-kit keyboard dragging conflicts with 002's focus and menu handling | Keyboard moves are tested in e2e in three browsers; "Move to…" in the card menu is always there as the fallback. |
| Markdown links or HTML in descriptions become an injection path | Raw HTML off, link validation on, and a test of known injection strings; rendered output goes through React, never `dangerouslySetInnerHTML` of unsanitised text. |
| Live messages arrive out of order or are missed while reconnecting | Messages carry absolute values (rank, column), not deltas; every reconnect refetches the open pages. |
| `change_event` grows without bound before a dispatcher exists | Rows are small (IDs and changed fields). Retention is TODO(RETENTION_PERIODS); the plugin feature adds delivery and cleanup. |

## Complexity Tracking

| Exception or deferral | Why it's needed | Simpler alternative rejected because |
|---|---|---|
| `change_event.action` without a `CHECK` (VIII asks for enums via `CHECK`) | The action list grows with every later feature, and SQLite can only alter a `CHECK` by rebuilding the table, which would copy every change event | A `CHECK` now means a table-rebuild migration in each future feature; validating in `packages/shared` with a test gives the same guarantee for writes from this codebase |
| XV's filter box and global search deferred | Search is its own feature with FTS5, query syntax and ranking | Building a partial filter box now would be replaced, not extended |
| IX's MCP coverage deferred | The MCP server is its own feature | Every action is already an API endpoint, so the MCP tools can wrap them |
| XVI's template management deferred | Template editing, workspace defaults and detaching are a feature of their own | Projects already link to a template, so adding management later needs no data migration |
