# Implementation Plan: Search Tasks

**Branch**: `010-search` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

## Summary

Feature 010 adds task search:

- **The index:** SQLite FTS5 over task titles and descriptions and over comment bodies, kept in
  step by triggers. That puts every write path's index update inside the same statement and
  batch, as XV requires (research R1).
- **The parser:** one query parser in `packages/shared` defines the language for the API and the
  UI (R2).
- **The compiler:** the server turns a query into FTS5 `MATCH` plus filter subqueries, with no
  `LIKE` and JSON-packed parameters (R3).
- **Where it's used:** one search endpoint serves the palette, the search page and the list
  filter. Board column pages take the same `q` (R8).
- **The web:** a `mod+K` / `/` palette, a search page, a filter box with chips on the board and
  list, and the query in the address (R8, R9).
- **No new dependencies.**

## Technical Context

- **Language/Version:** TypeScript 7.0, as before.
- **Storage:** D1. Migration `0008_search.sql` adds 2 mapping tables, 2 FTS5 tables and 6
  triggers, plus the backfill (data-model.md).
- **Testing:** Vitest in workerd (parser, compiler, endpoints, index freshness, isolation,
  budgets, bench) and Vitest in jsdom. No E2E (owner, 2026-11-30).
- **Performance goals:** 200 ms per project search at 10,000 tasks; 300 ms global.
- **Constraints:** no `LIKE`; at most 100 bound parameters; per-endpoint budgets; WCAG 2.2 AA.
- **Scale:** 1 new endpoint and 1 extended; 1 page, 1 palette, 1 filter bar on 2 views.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.2.0.*

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | FTS5 in D1; no external service |
| II | One D1 | ✅ | Forward-only `0008`; triggers in-database |
| III | One contract | ✅ | Living contract first; OpenAPI snapshot |
| IV, V | Plugins | N/A | No events; plugin writes are indexed by the triggers |
| VI | Isolation | ✅ | Scope from membership or `resolveScope`; filter values resolved inside the scope; isolation tests |
| VII | Identity | N/A | |
| VIII | Data model | ✅ | Integer-keyed mapping tables for stable FTS rowids |
| IX | MCP | Deferred | The same parser serves 013's `search_tasks` |
| X | Scale | ✅ | Bench at 10,000 tasks and 50,000 comments; budgets |
| XI | Tests | ✅ | R10 |
| XII | Hierarchy | ✅ | `parent:` subtree; ancestor chains in results; the dimmed tree |
| XIII | Communication | ✅ | Every row is a catalogue key; glossary gains Search, Filter, Query |
| XV | Search | ✅ | Every XV bullet except "backlog, calendar" views, which don't exist yet; MCP parity with 013 |
| XVI | Templates | ✅ | `status:` by column name across templates |
| XVII | Reuse | ✅ | FTS5, Base UI, 007's time-zone helpers, 009's name keys; custom parser (no library parses this syntax) |

**Gate result: PASS.**

## Project Structure

```text
packages/shared/src/search.ts           # parser, serializer, constants (new)
apps/server/migrations/0008_search.sql  # (new)
apps/server/src/repositories/search-compile.ts       # query → SQL (new)
apps/server/src/repositories/search.ts  # search, jump, highlights (new)
apps/server/src/routes/search.ts        # GET /api/search (new)
apps/server/src/repositories/tasks.ts   # columnPage q
apps/web/src/lib/search.ts              # queries, url params (new)
apps/web/src/components/search/{SearchPalette,SearchResults,FilterBar,FilterChips}.tsx  # (new)
apps/web/src/routes/_app/search.tsx     # (new)
apps/web/src/components/tasks/{Board,TaskTree}.tsx, routes for board/list  # filter
docs/self-hosting.md (the export caveat), GLOSSARY.md
```

## Phases

1. **Setup:** the living contract and the glossary.
2. **Foundation:** the shared parser with tests; migration `0008` with triggers, backfill and
   tests; the compiler with tests.
3. **US1 + US3, server:** the search endpoint (free text, comments, filters, problems, jump,
   highlights), isolation, freshness, budgets. **MVP server.**
4. **US2, server:** `q` on column pages, plus `project` scope with ancestors.
5. **US1–US4, web:** palette and hotkeys; search page; filter bar with chips on the board and
   list; the dimmed list tree; the query in the URL.
6. **Polish:** bench; docs; full gates; reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| A missed write path leaves the index stale | Triggers, not app code; freshness tests over every write path |
| FTS rowid drift | Integer-keyed mapping tables (R1) |
| Query syntax errors from user text | Words quoted and stripped of FTS syntax; parser tests with hostile input |
| Leaks through filter values or the jump | Values resolved within scope only; isolation tests |
| Slow filter-only queries on big projects | Indexed filters (status_category, project) with the 003 indexes; bench |
| Backups miss virtual tables | Documented now; 015 rebuilds the index after a restore |
