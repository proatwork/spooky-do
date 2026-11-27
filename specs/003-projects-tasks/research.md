# Research: Projects and Tasks

Decisions for feature 003. Each has the decision, why, and what was rejected. Facts about
existing code are from the repository as of 002 (commit `ae66eb7`).

## R1. Where the data lives and how it's scoped

- **Decision:** new `[OWN]` tables in migration `0003_projects_tasks.sql`, in 001's conventions:
  snake_case, text IDs from `newId()`, epoch-millisecond timestamps, `CHECK` for fixed enums.
  Every task row also carries `workspace_id` (denormalised from its project) so every repository
  query filters by the `WorkspaceScope` directly, as constitution VI requires, without a join.
- **API shape:** everything sits under `/api/workspaces/{id}/…`, so 001's `workspaceAccess`
  middleware resolves the scope in one query, as it does for members and invitations. A task is
  addressed by its reference (`ENG-42`) within the workspace, which is unique because keys are.
- **Rejected:** top-level `/api/tasks/{id}` routes (each would need an extra lookup to find the
  workspace before checking access).

## R2. Query budgets (amends the spec's table)

- **Finding:** 001's baseline is 2 queries before any work: the session lookup and the
  workspace-plus-membership lookup. 001's workspace-scoped reads cost 3 and its writes 5–6.
- **Decision:** reads stay as the spec set them. Writes need one read before the atomic batch
  (the rank neighbours, the current values for the change record, or the subtree for a move),
  so their budgets rise by 1–2. The spec's table is amended to match, explicitly (see spec.md
  Performance and Query Budget).
- Every new row in 001's living `contracts/http-api.md` gets an `expectBudget` assertion, which
  `test/budgets/coverage.test.ts` already enforces.

## R3. Ordering on the board (fractional ranks)

- **Decision:** each task has a `rank` text key, ordered lexicographically. Moving a task writes
  only that task's row (constitution VIII). Keys come from the standard algorithm used by Figma
  and Linear (`generateKeyBetween(before, after)`).
- **Ties:** two people dropping into the same gap at once can get equal keys. Order is
  `(rank, id)`, so it's still total and identical for everyone (SC-008). A later move between
  equal keys uses the neighbour IDs to break the tie.
- **Key growth:** keys lengthen only when people keep inserting into the same gap. No rebalancing
  job in 003; a column with a key longer than 64 characters is renumbered in one batch on the next
  move into it (the only case that writes more than one row), covered by a test.
- **Library or hand-written:** see R12 (needs the owner's approval).

## R4. Task numbers

- **Decision:** `project.next_task_number`. Creating a task takes it and increments it in the same
  batch: `INSERT … SELECT next_task_number FROM project WHERE id = ?` then
  `UPDATE project SET next_task_number = next_task_number + 1`. D1 runs a batch as one
  serialised transaction, so two creations can't get the same number. `UNIQUE (project_id,
  number)` backs it up. Numbers are never reused (FR-007).

## R5. Hierarchy (constitution XII)

- **Storage:** `parent_id` is the only source of truth. `depth` (1–5) is stored too, as a
  derived value kept in step by every write that changes `parent_id`, so depth checks and the
  board's "top-level only" filter don't need a recursive query.
- **Reads in one query each:** the ancestor chain and the subtree use `WITH RECURSIVE` (SQLite
  supports it, and D1 runs it as a single statement).
- **Race-safe writes:** a check before the batch isn't enough, because two concurrent moves could
  together create a cycle or a sixth level. So the guard is in the write itself:
  `UPDATE task SET parent_id = ?, depth = ? … WHERE id = ? AND NOT EXISTS (recursive ancestors of
  the new parent containing this task) AND (new depth + subtree height) <= 5`. If `changes` is 0,
  the server re-reads to tell "cycle" from "too deep" from "gone" and answers with the matching
  error. The same pattern guards creating a subtask (parent depth < 5, parent not archived) and
  restoring a subtask (parent not archived).
- **Moving a subtree** updates `depth` for every descendant with one `UPDATE … WHERE id IN
  (recursive subtree)` in the same batch.

## R6. Progress counts

- **Decision:** each task stores `descendant_count` and `descendant_done_count`. Every write that
  creates, archives, restores or re-parents a task, or moves it into or out of a done-category
  column, adjusts these counters on its ancestors (at most 4 rows) in the same batch. The board
  then shows progress without a subtree query per card.
- **Constitution VIII ("moving a task writes one row"):** read as applying to reordering. A plain
  reorder or a move between columns of the same category still writes one row. Only a change of
  done-ness or hierarchy also touches ancestors. Recorded in the Constitution Check.
- **Re-parenting** updates both the old and the new ancestor chains.
- **Rejected:** computing progress at read time (a recursive query per card would break the
  column-page budget).

## R7. Open-task counts on the workspace home

- **Decision:** `task.status_category` is denormalised from the task's column on every status
  change. An index on `(project_id, archived_at, status_category)` makes the per-project open
  count an index-only `GROUP BY` within the list-projects budget (3 queries).
- **Rejected:** a counter column on `project` (one more row in every task write; the index is
  enough at 100 projects × 10,000 tasks).

## R8. Change records and the outbox (constitution IV, VIII)

- **Decision:** a `change_event` table, written in the same batch as every project or task
  change: workspace, project, subject (`project` or `task`) and its ID, action
  (`task.created`, `task.updated`, `task.moved`, `task.reparented`, `task.archived`,
  `task.restored`, `project.created`, `project.updated`, `project.archived`,
  `project.restored`), actor, `via` (`app` or `api` now; `mcp` and `plugin` later), the changed
  fields as JSON (IDs and values only, so payloads stay small), a per-subject `sequence` computed
  in the same statement (`COALESCE(MAX(sequence), 0) + 1` for that subject), `created_at` and a
  null `delivered_at`.
- **No dispatcher in 003:** there are no plugins yet. Rows accumulate with `delivered_at` null, and
  the future dispatcher feature picks them up. Retention follows TODO(RETENTION_PERIODS).
- **`action` values:** no `CHECK`. This list grows with every later feature, and SQLite can only
  change a `CHECK` by rebuilding the table. The allowed values live in `packages/shared` and are
  validated by the repository, with a test. Documented as the one exception to "enums via CHECK".
- **Audit log:** project archiving is not added to `audit_log_entry`. Its `CHECK` lists would need
  a table rebuild, and `change_event` already records who archived what.
- **`via`:** `app` when the request comes from the web app (same-origin cookie session), `api`
  otherwise. Until API tokens exist, everything is `app`.

## R9. Live updates (constitution X)

- **Decision:** a `ProjectHub` Durable Object per project, with WebSocket Hibernation, like 001's
  `UserChannel`. A browser connects to `GET /ws/project/{projectId}` while a board, list or task of
  that project is open. The Worker authenticates the upgrade and checks workspace access before
  forwarding it, setting the session ID header exactly as `/ws/user` does.
- **After each committed write** the Worker calls the hub (in `waitUntil`) with a small message:
  type, task IDs, the changed fields and the acting session ID. The hub sends it to every socket
  except the acting session (001's exclusion rule, FR-032).
- **Clients** patch their TanStack Query cache from the message when it carries everything needed
  (moves, field edits), and refetch the affected task otherwise.
- **Access changes:** when someone loses access to the workspace (001's `ACCESS_REVOKED`), the
  client closes its project sockets. The hub needs no membership list.
- **001's `live-channel.md` is amended** with the project hub's endpoint and messages, keeping one
  live contract.
- **Rejected:** sending project changes over the per-user channel (fan-out to every member's
  channel on every edit, against constitution X's per-project hub).

## R10. Board and list loading

- **Board:** one request per column page, 50 tasks, ordered by `(rank, id)`, with an opaque
  cursor. Done and cancelled columns load the same way, newest activity first is not needed. The
  index `(project_id, column_id, archived_at, depth, rank, id)` serves the board with or without
  subtasks (FR-021, depth filter).
- **List:** top-level tasks paged by the chosen sort; each expanded row loads its children (one
  request per expansion, at most 5 levels). Sorting applies among siblings (FR-022).
- **View preference:** the last view (board or list) and collapsed rows are kept in the browser
  (`localStorage`, per project). That avoids a write per toggle; the spec's Key Entities line is
  amended to say "in this browser".

## R11. Search index

- **Decision:** no FTS5 table in 003. Search (constitution XV) is a later feature. Its migration
  will create the table and backfill it in chunked batches, and every task write from then on
  updates it in the same batch. Leaving it out now keeps every 003 write one statement shorter.

## R12. Dependencies (approved by the owner, 2026-11-27)

The owner approved all three picks below (2026-11-27). The fallbacks are kept for the record. Versions are pinned exactly and must be at least 7 days old (`minimumReleaseAge`).

| Need | Pick | Fallback without a dependency | Trade-off |
|---|---|---|---|
| Drag and drop on the board and list | `@dnd-kit/core` + `@dnd-kit/sortable` | Native HTML5 drag and drop, plus "Move to…" and keyboard shortcuts | dnd-kit gives touch dragging, keyboard dragging with screen-reader announcements and autoscroll. Native HTML5 has no touch support and no announcements, so phones would use "Move to…" only. |
| Rendering the Markdown description | `markdown-it` with raw HTML off and its default link validation | Plain text descriptions in 003 (a spec change: FR-008 says formatted text) | One small dependency family. Hand-writing a safe Markdown renderer is the kind of thing constitution XVII says not to build. |
| Fractional rank keys | `fractional-indexing` (about 150 lines, no dependencies) | About 60 lines hand-written, with property tests | Tiny either way. The library is the reference implementation, and XVII prefers reuse. |

## R13. Workflow template seeding

- **Decision:** the migration inserts the starter template and its three columns with fixed IDs
  (`wft_starter`, `wfc_todo`, `wfc_in_progress`, `wfc_done`), categories todo, in progress and
  done, so tests and fixtures can name them. `workflow_template.workspace_id` is null for
  deployment templates, ready for XVI's company and workspace templates later. Projects link to
  the template by ID; columns aren't copied (XVI "linked").

## R14. Description editing

- **Decision:** the description is Markdown text, edited in a plain `textarea` with Write and
  Preview tabs, and rendered with the R12 renderer. A rich-text editor (Tiptap, ProseMirror) is
  rejected: much larger dependencies, and Markdown matches what comments will use (constitution
  XIII).

## R15. Permissions

- **Decision:** reuse `workspaceAccess(minRole, { write })`. Reads need `viewer`; task and
  project writes need `member`; project archive and restore need `admin`. Writes to an archived
  project are refused with a new error `PROJECT_ARCHIVED` (409), alongside 001's
  `WORKSPACE_ARCHIVED`.
- **New error codes:** `PROJECT_KEY_TAKEN` 409, `PROJECT_ARCHIVED` 409, `HIERARCHY_TOO_DEEP` 422,
  `HIERARCHY_CYCLE` 422, `PARENT_ARCHIVED` 409, `NOT_A_MEMBER` 422 (assigning someone outside the
  workspace). Each carries its catalogue sentence (constitution XIII).

## R16. Testing

- **Server (workerd):** every endpoint's budget; isolation across workspaces and roles, extending
  001's `isolation/workspace-matrix.test.ts`; hierarchy rules including the concurrent-move race
  (two batches run together); numbering under concurrency; counters after every kind of write;
  the change record in the same batch as each write.
- **Shared:** rank keys (ordering, between equal keys, growth), key validation.
- **Web (jsdom):** board, list tree, task detail editing and revert-on-failure, Move to parent,
  confirmations, Viewer read-only.
- **End to end (three browsers):** create and track work (US1), the detail view and links (US2),
  a five-level chain (US3), the archive (US5), and two contexts watching each other (US6),
  keyboard-only moves, the axe scan of the new screens, and a 10,000-task project for SC-002
  (seeded by SQL, as `e2e/support.ts` already does for state the API can't create quickly).
