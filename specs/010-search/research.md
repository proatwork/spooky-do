# Research: Search Tasks

Decisions for feature 010, against the code as of `009-labels-templates` (`315a5fe`). No new
dependencies: FTS5 is built into D1 (cloudflare-platform-facts.md "Extensions"), and the UI uses
Base UI's dialog and combobox, already in use.

## R1. The index: regular FTS5 tables keyed by stable integer ids, kept by triggers

- **Decision:** two FTS5 tables that store their own text, `task_fts(title, description)` and
  `comment_fts(body)`. Their `rowid` comes from two small mapping tables with an `integer primary
  key`, `task_search(rowid, task_id unique)` and `comment_search(rowid, comment_id unique)`.
  Triggers on `task` and `comment` keep them in step: after insert, after an update of the text,
  and after delete. Tokenizer `unicode61 remove_diacritics 2`, `prefix='2 3 4'`.
- **Why triggers:** XV asks for the index to change in the same `batch()` as the write. A trigger
  runs inside the very statement that writes, so every write path is covered, including the
  re-map worker, imports and future plugins. Adding index statements by hand to each write would
  miss one sooner or later (SC-004).
- **Why not external content (`content='task'`):** an external-content FTS table points at its
  source table's implicit `rowid`. `task` and `comment` have text primary keys, so their rowids
  aren't stable across a `VACUUM`. The mapping tables' `integer primary key` rowids are stable.
  Storing the text twice costs space, and `highlight()` and `snippet()` keep working without a
  join.
- **Why not delete by `task_id` in the FTS table:** an `UNINDEXED` column can't be looked up
  without a scan. Deleting by `rowid` is direct.
- **Deleted comments** (`body` null) have no index row. An edit replaces it.
- **The backfill** in the migration indexes existing tasks and live comments.
- **Caveat for 015:** `wrangler d1 export` doesn't export virtual tables. The backup feature must
  rebuild the FTS tables from `task` and `comment` after an import (`insert into task_fts(task_fts)
  values('rebuild')` doesn't apply to regular tables, so the rebuild is a re-insert).
  docs/self-hosting.md records it.

## R2. One query language, parsed once in `packages/shared`

- **Decision:** `packages/shared/src/search.ts` exports:
  - `parseQuery(text) → { words, filters: [{ key, value, negated, raw }], ref, problems }`,
    with quotes, `-` negation, `key:value`, comparisons (`<`, `<=`, `>`, `>=`, `..` ranges) and the
    20-word and 500-character limits;
  - `serializeQuery(ast)`, so chips can rewrite the text without losing what the person typed;
  - the filter keys, `is:` values and relative date words.

  The server compiles the result to SQL; the web reads it to drive the chips. One parser means
  the API and the UI can't drift (XV parity).
- **Unknown keys** are reported as problems (`unknown_filter`) and dropped. Unknown values are
  found by the server (it knows labels, people and columns) and reported the same way.

## R3. Compiling to SQL without `LIKE` and within D1's limits

- **Free text:** the words go into one FTS5 `MATCH` expression. Each word is stripped of FTS5
  syntax characters, double-quoted and marked as a prefix (`"lapt"*`); all words are required.
  The person's text never reaches FTS5 as syntax, so no query can be malformed (spec Edge Cases).
- **Filters** become `exists`/`in` subqueries on the task. Lists of values travel as a single
  JSON parameter read with `json_each`, so a query never comes near D1's 100-bound-parameter
  limit.
  - `assignee:` matches members by `instr(lower(name), ?)` or `instr(lower(email), ?)`. This is a
    scan over the workspace's members (hundreds at most), not over tasks; XV's no-`LIKE` rule is
    about text search over tasks.
  - `label:` matches `label.name_key` (009's `labelNameKey`).
  - `status:` matches column names with the same key, among the columns of the tasks' templates.
  - `is:` uses `task.status_category` and `archived_at`.
  - `parent:` uses a recursive CTE over `parent_id`.
- **Unknown values** (no such label, person, column or task) are found in the same batch as the
  search, by reading which names matched.
- **Ranking:** with free text, `bm25(task_fts, 10.0, 1.0)` weighs the title over the
  description. Without free text, newest updated first.
- **Paging:** 25 per page. The cursor is an offset (BM25 order isn't keyset-friendly), capped at
  1,000 results.

## R4. Scope and permissions

- **Global:** tasks whose `workspace_id` is in the person's `member` rows.
- **One workspace:** the usual `resolveScope` check, so deployment admins can search a workspace
  they open (spec Clarifications).
- **Project:** that workspace plus `project_id`, for the board and list filters.
- Labels, people and columns used to resolve filters are looked up only within the scope's
  workspaces, so a filter value can't confirm that something exists elsewhere (SC-003).

## R5. Comments

- **With "Include comments" on**, the free text also runs against `comment_fts` for live comments
  of live tasks in scope. A task found both ways appears once, with its best rank, and carries the
  best comment's id and `snippet()` excerpt. The UI opens the task with `?comment=` as 006's
  deep links do.
- **Filters apply to the task,** whichever way it matched.

## R6. Highlights

- `highlight(task_fts, 0, char(2), char(3))` marks the title, and `snippet(task_fts, 1, char(2),
  char(3), '…', 16)` gives a description excerpt. The server turns the markers into
  `[{ text, match }]` segments, so the web renders them with no HTML from the server.

## R7. Dates

- Relative words resolve in the person's time zone: the profile's (007), else a `tz` query
  parameter the web sends, else UTC. They resolve to local calendar dates for `due` (a date
  column) and to epoch-millisecond ranges for `created`. 007's `zonedTime` helpers in
  `digest-schedule.ts` do the conversion.

## R8. Board, list and the search page

- **Board:** `GET …/columns/{columnId}/tasks?q=` filters the column page by the compiled query
  (in rank order, not by relevance), and its first page carries the match `total`.
- **List:** `GET /search?project=KEY&q=` returns the matches plus an `ancestors` map, from which
  the web builds the dimmed tree (FR-016).
- **Search page:** `/search?q=&workspace=&comments=1`, a TanStack Router route with validated
  search params. The project views keep `q` in their search params too (FR-004).

## R9. The palette

- A Base UI dialog with a combobox-style listbox: an input, then the results as options. Arrow
  keys move and Enter opens. It debounces by 150 ms and cancels earlier requests (TanStack Query
  `signal`). `mod+K` opens it anywhere, and so does `/` unless focus is in a text field.
- A query that's only a task reference uses `GET /search`'s `jump` field: the ref if the person
  can see that task.

## R10. Tests and bench

- **Parser:** unit tests over every filter form, quoting, negation, limits and problems.
- **Server:**
  - every filter, alone, combined and negated, against generated tasks (SC-005);
  - isolation across workspaces, for results, filter values, the jump and comments (SC-003);
  - the index after every write path: create, title and description edits, moves, the re-map
    worker, archive, comment create, edit and delete (SC-004);
  - budgets.
- **Bench:** 10,000 tasks and 50,000 comments, with timed free-text, filter-only and combined
  searches (SC-002).
- **Web (jsdom):** palette keyboard flow and debounce, chips and text in step, board and list
  filtering, the URL.
