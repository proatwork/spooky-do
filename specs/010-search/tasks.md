---
description: "Task list for feature 010: search tasks"
---

# Tasks: Search Tasks

**Input**: Design documents from `/specs/010-search/`: plan.md, spec.md, research.md (R1–R10),
data-model.md, contracts/http-api.md.

**Tests**: required (constitution XI). Unit and integration tests only; no E2E (owner,
2026-11-30). Each story's tests include an `expectBudget` test for every endpoint it adds.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 [P] Copy `specs/010-search/contracts/http-api.md` into `specs/001-setup-signin-workspaces/contracts/http-api.md` under "Search (feature 010)", and add `q` to 003's column-page row (constitution III)
- [X] T002 [P] Add Search, Filter and Query to `GLOSSARY.md`; add the `wrangler d1 export` caveat for FTS tables to `docs/self-hosting.md` (research R1)

## Phase 2: Foundational

- [X] T003 [P] `packages/shared/src/search.ts` (new):
  - `parseQuery` and `serializeQuery`;
  - the constants (data-model.md "Shared constants");
  - export it from the package index.

  Tests in `packages/shared/test/search.test.ts` cover words, quotes, negation, every filter key and comparison form, ranges, relative dates, the ref-only query, the word and length limits, unknown keys, hostile input (FTS syntax characters, unbalanced quotes), and the serialize round trip.
- [X] T004 Migration `apps/server/migrations/0008_search.sql` (data-model.md: `task_search`, `task_fts`, `comment_search`, `comment_fts`, triggers, backfill). Apply it with `pnpm db:migrate:local` and run `pnpm db:types`. Tests in `apps/server/test/repositories/migration-0008.test.ts` cover the backfill and every trigger: insert, title or description update, an update of another column (no reindex), a comment delete (body null), and diacritics and prefix matches.
- [X] T005 `apps/server/src/repositories/search-compile.ts` (new): the parsed query plus scope become the FTS `MATCH` expression and filter SQL (research R3, R7), with JSON-packed parameters. Unit tests in `apps/server/test/search/compile.test.ts`.

## Phase 3: User Stories 1 and 3 (P1), server 🎯 MVP

- [X] T006 [US1] Tests first, in `apps/server/test/routes/search.test.ts`:
  - free-text prefix match and ranking (title over description);
  - comments on and off;
  - highlights and excerpts;
  - the jump;
  - each filter, its negation and its "any of", against generated tasks (SC-005);
  - problems for unknown keys and values;
  - archived tasks;
  - paging;
  - global scope across member workspaces only;
  - isolation: results, filter values, jump and comments never cross workspaces (SC-003);
  - index freshness after every write path (SC-004);
  - budget 4.
- [X] T007 [US1] `apps/server/src/repositories/search.ts` (new) and `apps/server/src/routes/search.ts` (new): `GET /api/search` (contracts), mounted in `index.ts`. Classify it in the isolation matrix and regenerate OpenAPI.

*Notes: the trigger tests live in `test/routes/search.test.ts` ("index freshness") rather than a separate migration test. Results carry each match's ancestor chain, so the separate `ancestors` map in the contract was dropped. A `task_updated_idx` index serves filter-only searches. FTS shadow tables are excluded from codegen (`excludePattern`).*

## Phase 4: User Story 2 (P1), server

- [X] T008 [US2] `q` on column pages (`apps/server/src/repositories/tasks.ts` `columnPage`, `routes/tasks.ts`), with `problems` in the response, and `project` scope with `ancestors` in search. Tests in `test/routes/search.test.ts` and `test/routes/tasks-board.test.ts`, including budget 4.

## Phase 5: User Stories 1–4, web

- [ ] T009 [P] [US1] `apps/web/src/lib/search.ts`: the query, a debounce, cancellation, and the `q`/`comments`/`workspace` URL params. `components/search/SearchPalette.tsx`: the dialog and listbox, keyboard flow, the jump, "See all results". The `mod+K` and `/` hotkeys in the app shell. jsdom tests.
- [ ] T010 [P] [US4] `routes/_app/search.tsx`: the search page with the query, chips, scope select, comments toggle, results, "Show more" and problems. jsdom tests.
- [ ] T011 [US3] `components/search/FilterBar.tsx` and `FilterChips.tsx`: the text box plus chips for Assignee, Status, Priority, Label and Due, kept in step with the text through `serializeQuery`. jsdom tests.
- [ ] T012 [US2] The board filter: the bar, column pages with `q`, match counts and the empty state. The list filter: search with `project`, and the dimmed ancestor tree (FR-016). `q` stays in the board and list routes' search params. jsdom tests.

## Phase 6: Polish

- [X] T013 [P] Bench in `apps/server/test/bench/search.test.ts`: 10,000 tasks and 50,000 comments, with free text, filters only and combined, timed against 200 ms (project) and 300 ms (global) (SC-002).
- [ ] T014 Full gates: `pnpm check`, `typecheck`, `build`, `openapi:check`, `i18n:check`, `test`.
- [ ] T015 Reviewers per the owner's CLAUDE.md. Fix real issues and list the skipped ones.

## Dependencies

- T003 comes before T005, T005 before T007, and T004 before T006 and T007.
- T008 needs T007.
- The web tasks need the server API (T007, T008).
- Polish comes last.

## Strategy

The server MVP is phases 2–3. Phase 5's web tasks can be delegated as a block once the API is
built. Commit once per phase.
