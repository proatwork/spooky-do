# Data Model: Search Tasks

Migration `apps/server/migrations/0008_search.sql`, forward-only. Types are regenerated with
`pnpm db:types` (FTS tables are virtual and left out of Kysely's types; they're queried with raw
SQL).

## Shared constants (`packages/shared/src/search.ts`)

| Name | Value |
|---|---|
| `SEARCH_FILTER_KEYS` | `assignee`, `status`, `is`, `priority`, `label`, `due`, `created`, `parent` |
| `IS_VALUES` | `open`, `done`, `backlog`, `todo`, `in_progress` (also `in-progress`), `cancelled`, `archived` |
| `RELATIVE_DATES` | `today`, `tomorrow`, `yesterday`, `this-week`, `next-week`, `last-week`, `overdue` (due only), `none` (due only), `-Nd`, `+Nd` |
| `MAX_QUERY_LENGTH` | 500 |
| `MAX_QUERY_WORDS` | 20 |
| `SEARCH_PAGE_SIZE` | 25 |
| `MAX_SEARCH_RESULTS` | 1,000 (the deepest page offset) |
| `SEARCH_DEBOUNCE_MS` | 150 (web) |

## New tables

### `task_search` (stable ids for the index, research R1)

| Column | Type | Rules |
|---|---|---|
| `rowid` | integer | `primary key` (stable) |
| `task_id` | text | `not null unique`, references `task (id)` |

### `task_fts` (FTS5)

`create virtual table task_fts using fts5(title, description, tokenize = 'unicode61
remove_diacritics 2', prefix = '2 3 4')`. `rowid` = `task_search.rowid`.

### `comment_search`

| Column | Type | Rules |
|---|---|---|
| `rowid` | integer | `primary key` |
| `comment_id` | text | `not null unique`, references `comment (id)` |

### `comment_fts` (FTS5)

`fts5(body, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3 4')`. Only live comments
(`body` not null) have a row.

## Triggers

| Trigger | On | Does |
|---|---|---|
| `task_search_ai` | after insert on `task` | add the `task_search` row and index title and description |
| `task_search_au` | after update of `title`, `description` on `task` | delete and re-insert the FTS row (same rowid) |
| `task_search_ad` | after delete on `task` | delete the FTS and mapping rows |
| `comment_search_ai` | after insert on `comment` | when `body` is not null, add the mapping row and the FTS row |
| `comment_search_au` | after update of `body` on `comment` | delete the FTS row; re-insert when the new `body` is not null |
| `comment_search_ad` | after delete on `comment` | delete both |

## Backfill

Every existing task, and every comment with a body, gets its mapping and FTS rows in the
migration.

## Derived (per search, not stored)

- **Scope:** member workspaces, one workspace, or one project (research R4).
- **Match set:** `task_fts match ?`, union `comment_fts` matches mapped to tasks (with comments
  on), intersected with the compiled filters.

## Caveat for later migrations

A migration that rebuilds `task` or `comment` (create-copy-drop-rename, as 0006 and 0007 did for
`audit_log_entry`) drops these triggers with the old table. It must re-create them, and use
`pragma defer_foreign_keys = on` for the `references task (id)` and `references comment (id)` keys.
