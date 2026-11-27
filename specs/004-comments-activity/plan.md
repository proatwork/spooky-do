# Implementation Plan: Comments and Activity

**Branch**: `004-comments-activity` | **Date**: 2026-11-27 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-comments-activity/spec.md`

## Summary

Feature 004 adds a comment thread and a history timeline to every task, mentions, and an Activity
view per project.

- **The timeline reads `change_event`**, the outbox feature 003 already writes on every change
  (research R1). Comments record `comment.*` events on their task, so one indexed, keyset-paged
  query returns a task's whole story in order (research R2).
- **Storage:** one new table each for comments and mentions, plus a comment counter on `task`.
  Deleting a comment removes its text for good (research R4).
- **Sentences** are built in the web app from catalogue keys (research R8).
- **Live updates** reuse 003's project hub with three new messages (research R10).
- **No new dependencies.**

## Decisions Recorded (2026-11-27)

- **Comment events use the task as subject:** `change_event.subject_type` has a `CHECK` that SQLite
  can't change without rebuilding the table (research R2).
- **Before values recorded from now on:** `task.moved` records `fromColumnId` and `task.updated`
  records `fromTitle`. Archiving and restoring record an event on each descendant (research R3).
  Older events read with what they have (spec Clarifications).
- **Mentions are tokens** `@[label](mention:userId)` in the text, plus a join table (research R6).
  The mention autocomplete is built in-house, about 120 lines (research R7).
- **Spec amended:** "via {plugin}" becomes "via a plugin" until plugins record their name; an old
  title change reads "renamed this to "{new}"" (research R8).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001–003.

**Primary Dependencies**: as in 003 (React 19, TanStack Router and Query, Tailwind 4, Base UI,
i18next, Hono with `@hono/zod-openapi`, better-auth, Kysely, markdown-it, dnd-kit). No new
packages.

**Storage**: D1. Migration `0004_comments.sql` adds `comment`, `comment_mention`,
`task.comment_count` and the index `change_event_project_idx` ([data-model.md](./data-model.md)).
The browser keeps the timeline filter in `localStorage`.

**Testing**: Vitest in workerd for the server, Vitest in jsdom for the web app, Playwright in
three browsers, axe, all as in 003.

**Target Platform**: Cloudflare Workers; current Chromium, Firefox and Safari, 320 px and up.

**Project Type**: web application; one Worker serves the SPA and the API.

**Performance Goals**:

- latest timeline or activity entries within 1 second at the spec's size;
- a person's own comment visible within 0.1 seconds (optimistic);
- others' within 5 seconds.

**Constraints**:

- per-endpoint D1 budgets (spec; research R13), asserted by tests;
- every comment write and its change event in one `batch()`;
- no comment text in change events;
- WCAG 2.2 AA;
- no new dependencies.

**Scale/Scope**:

- 500 comments and 2,000 events per task, 200,000 events per project;
- 5 endpoints, 3 live messages, 1 new page, about 5 new components.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.0.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | D1 and the existing `ProjectHub`; nothing new at runtime |
| II | One D1 database | ✅ | Two tables, one column and one index by a forward-only migration; writes in `batch()` |
| III | One API contract | ✅ | Five `@hono/zod-openapi` routes, copied into 001's living contract first; OpenAPI snapshot updated |
| IV | Plugins and event hooks | ✅ (outbox) | Every comment write records `comment.created`, `comment.edited` or `comment.deleted` in the same batch, with the task's per-subject sequence. Descendant archive events make each task's history complete for future subscribers. |
| V | Plugin reference | ✅ | The new actions and payloads are documented in data-model.md |
| VI | Workspace isolation | ✅ | `comment.workspace_id` and `comment_mention.workspace_id` denormalised. Every query is scoped; mention targets must be members; the isolation matrix gains every endpoint. |
| VII | Identity | ✅ | No change |
| VIII | Data model first | ✅ | Join table for mentions; epoch-ms timestamps; `newId()` IDs, except descendant event IDs made in SQL (research R3, Complexity Tracking); `CHECK` that a comment has text exactly when not deleted; soft delete of the row, hard delete of the text |
| IX | AI through MCP | Deferred | Every action is an API endpoint; the MCP feature wraps them |
| X | Scale within one database | ✅ | Spec size and budgets; keyset paging on indexed orders; counts denormalised; live through the per-project hub, no echo to the actor |
| XI | Tests are part of done | ✅ | Research R14 |
| XII | Task hierarchy | ✅ | Subtasks archived with a parent record it in their own history; re-parenting keeps comments and history |
| XIII | Communication | ✅ | Every Communication row becomes a catalogue key checked by `i18n:check`; glossary gains Comment, Mention, Timeline, Activity |
| XIV | Webhooks | N/A | Later, on the outbox |
| XV | Search | N/A | Comment search is out of scope (spec) |
| XVI | Workflow templates | ✅ | Sentences use column names from the project's template |
| XVII | Reuse before building | ✅ | Reuses markdown-it, the 003 renderer, `membersQuery`, the hub and the change-event writer. The mention textarea is custom because no Base UI part attaches to a word in a textarea (research R7). |
| Platform | Constraints | ✅ | No new secrets, bindings or settings |

**Gate result: PASS**, with one exception in Complexity Tracking.

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| `repositories/comments.ts` | about 200 lines | Scoped reads and batched writes with mention validation |
| `repositories/timeline.ts` | about 150 lines | Keyset pages over `change_event` with joins and the people and tasks maps |
| `components/ui/mention-textarea.tsx` | about 120 lines | Combobox pattern on a textarea (research R7) |
| `lib/timeline.ts` sentence builder | about 100 lines | Maps actions and payloads to catalogue keys |
| markdown-it mention rule | about 40 lines | Parses `@[label](mention:id)` |

## Project Structure

### Documentation (this feature)

```text
specs/004-comments-activity/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R14
├── data-model.md        # comment, comment_mention, task.comment_count, event payloads
├── quickstart.md        # validation scenarios
├── contracts/
│   ├── http-api.md      # endpoints, copied into 001's living contract
│   ├── live-channel.md  # hub messages, copied into 001's live-channel.md
│   └── ui-contract.md   # routes, names, components
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
packages/shared/src/
├── comments.ts                         # length limit, body schema, mention pattern (new)
├── projects.ts                         # CHANGE_ACTIONS gains comment.*
├── live.ts                             # COMMENT_* hub messages
└── errors.ts                           # TASK_ARCHIVED, COMMENT_DELETED

apps/server/
├── migrations/0004_comments.sql        # (new)
├── src/db/types.ts                     # regenerated
├── src/repositories/comments.ts        # (new)
├── src/repositories/timeline.ts        # (new)
├── src/repositories/tasks.ts           # fromColumnId, fromTitle, commentCount in TASK_SELECT
├── src/repositories/hierarchy.ts       # descendant archive and restore events
├── src/routes/comments.ts              # comment and timeline routes (new)
└── test/                               # routes, budgets, isolation, deleted-text, live

apps/web/src/
├── components/tasks/Timeline.tsx, TimelineEntry.tsx, CommentComposer.tsx   # (new)
├── components/tasks/TaskDetail.tsx     # mounts the Activity section
├── components/tasks/TaskCard.tsx, TaskTree.tsx   # comment counts
├── components/ui/mention-textarea.tsx  # (new)
├── components/ui/inline-markdown.tsx   # mention rule, read-only mode
├── routes/_app/workspace/$id_/p/$key/activity.tsx   # (new)
├── routes/_app/workspace/$id_/p/$key/route.tsx      # "Activity" view link
├── routes/_app/workspace/$id/members.tsx            # row anchors
├── lib/timeline.ts, lib/comments.ts    # (new)
├── lib/project-live.ts                 # COMMENT_* messages, timeline refetch
├── i18n/en.json                        # Communication rows
└── test/, e2e/
```

**Structure Decision**: the same monorepo; no new packages, Workers or bindings.

## Phases (handed to `/speckit-tasks`)

1. **Foundation:**
   - copy the contract rows into 001's living contracts;
   - shared constants and the mention parser, with tests;
   - migration `0004`, codegen overrides, regenerated types;
   - error codes and catalogue sentences;
   - 003 writes record `fromColumnId`, `fromTitle` and descendant archive events, with tests.
2. **User Story 1, comments (P1):**
   - comment create, edit and delete routes with budgets;
   - `commentCount` on tasks;
   - composer, thread and comment actions on the task page;
   - counts on cards and rows.
3. **User Story 2, the task timeline (P1):** the timeline route with the people and tasks maps;
   the sentence builder for every action, old payloads included; paging and the filter.
   **US1 and US2 together are the MVP.**
4. **User Story 3, mentions (P2):**
   - mention validation and the join table;
   - the mention textarea;
   - the markdown-it rule;
   - member-list anchors.
5. **User Story 4, project activity (P3):** the activity route and the Activity view.
6. **User Story 5, live (P3):** `COMMENT_*` publishing and the client refetches; the composer kept
   intact.
7. **Polish:**
   - isolation matrix, deleted-text test, performance e2e, axe;
   - keyboard flows, glossary;
   - quickstart run, full gates, reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| A deleted comment's text leaks through an event, the activity excerpt or a cached response | Events never carry text (tested); excerpts read `comment.body`, which is null once deleted; a test reads every endpoint and `change_event` after a delete |
| Mention tokens break Markdown or let crafted links through | The rule runs before markdown-it's link rule and only accepts IDs matching `newId()`'s alphabet; injection strings are tested as in 003 |
| Descendant archive events make the project activity noisy | Project activity leaves out events with `archiveRootId` (research R9) |
| Timeline sentences miss an action added by a later feature | The sentence builder has a test that every action in `CHANGE_ACTIONS` has a sentence |
| The mention textarea's keyboard handling conflicts with screen readers | It follows the WAI-ARIA combobox pattern and is tested in e2e in three browsers; screen-reader checking is a quickstart scenario for a person |

## Complexity Tracking

| Exception or deferral | Why it's needed | Simpler alternative rejected because |
|---|---|---|
| Descendant archive and restore events get IDs from `lower(hex(randomblob(16)))`, not `newId()` (VIII: app-generated IDs) | A subtree can have more rows than D1's 100 bound parameters per statement, so the IDs are made inside one `INSERT … SELECT` | Reading the descendants first and inserting in chunks costs extra round trips and can race with concurrent changes to the subtree |
| IX's MCP tools for comments deferred | The MCP server is its own feature | Every action is already an API endpoint |
