# Research: Labels and Workflow Templates

Decisions for feature 009, taken against the code as of `007-email` (commit `48de6fa`). No new
dependencies: dnd-kit (sortable lists), fractional-indexing (ranks), lucide-react (icons) and Base
UI (combobox, menus, dialogs) are already in use.

## R1. Labels: a workspace table and a join table

- **Decision:** `label` (workspace-scoped: name, `name_key`, colour, who and when) and `task_label`
  (task, label, who added it, when), as constitution VIII requires. `name_key` is the name trimmed,
  NFKC-normalised and lower-cased in the app (`labelNameKey` in `packages/shared`), with a unique
  index on `(workspace_id, name_key)`. SQLite's `nocase` and `lower()` only fold ASCII.
- **Tasks carry `labelIds`**, aggregated in the same query that reads the task
  (`(select json_group_array(label_id) from task_label where task_id = t.id)`). Board pages, list
  pages, My tasks and the task detail get labels without an extra query. Names and colours come
  from the workspace's label list, which is cached once per workspace. A rename then shows on every
  card without refetching tasks.
- **Attaching and detaching** write `label.attached` / `label.detached` on the task's
  `change_event`, with `changes: { labelId, name, color }`. The timeline shows the name the label
  had at the time (spec "History keeps the name").
- **Deleting a label** removes its `task_label` rows and the label in one batch, writes a
  `label.deleted` audit entry, and doesn't write a task event per task. 20,000 events for one
  admin action would flood timelines and the outbox. Timelines keep the earlier attach entries.
- **Limits** (200 per workspace, 20 per task) are enforced with guarded inserts:
  `insert … select … where (select count(*) …) < 20`. A zero-row result maps to the limit error.
- **Alternatives:** project-scoped labels (rejected: 010 searches across projects, and Kaneo's
  per-project label copies are the constitution's counter-example); labels as JSON on the task
  (rejected by VIII).

## R2. Colours and icons: presets only

- **Decision:** `COLOR_PRESETS = ["neutral", ...ACCENTS]` in `packages/shared/src/workflows.ts`.
  This reuses 002's accent presets, which are contrast-checked in both themes and rendered with
  `data-accent`. Neutral uses the surface tokens. `label.color` gets a CHECK; `workflow_column.color`
  is validated by the API, because SQLite can't add a CHECK to an existing column.
- **Icons:** `COLUMN_ICONS` is a fixed list of names mapped to lucide icons in
  `components/icons.tsx`. The defaults per category are: backlog `circle-dashed`, todo `circle`,
  in progress `circle-half`, done `circle-check`, cancelled `circle-x`. Further options: `eye`,
  `flag`, `clock`, `pause`, `rocket`, `bug`, `inbox`, `star`. The migration sets existing columns
  to their category's default.
- **Never colour alone:** a column always shows its icon and name; a label always shows its name.

## R3. Template scope, defaults and detached projects

- **Decision:** `workflow_template` gains:
  - `project_id`, set only on a detached project's own template;
  - `name_key`;
  - `version`, for edit conflicts (R7);
  - `created_by`, `updated_at`, `updated_by` and `deleted_at`.

  Scope follows from two columns:
  - company: `workspace_id` null and `project_id` null;
  - workspace: `workspace_id` set and `project_id` null;
  - a detached project's own: both set.
- **Every column still belongs to exactly one template** (XVI). A detached project's columns are
  just its own template's columns.
- **Joins:** while a detach or link runs, `project.template_id` has already flipped but some tasks
  still point at the old template's columns. So:
  - Move targets, creates and the default column join through `project.template_id`, live columns
    only.
  - Display and from-side reads join `workflow_column` by `task.column_id` alone: My tasks
    (already), the task detail's status, `moveTask`'s from-column.
  - The column-page check also accepts the project's `column_move` from-columns.
  - The status sort orders by the column's `rank`, not its `position`.
- **Names** are unique among live templates of one scope:
  `unique (coalesce(workspace_id, ''), name_key) where project_id is null and deleted_at is null`.
- **Defaults:**
  - The company default is `deployment_settings.default_template_id`, defaulting to `wft_starter`.
  - The workspace default and the detach lock live in a new `workspace_workflow` table
    (`workspace_id` primary key, `default_template_id` null, `allow_detach` default 1). No row means
    "company default, detaching allowed".
  - A separate table keeps these off better-auth's `organization` table, which 001 leaves to
    better-auth.
- **Templates are soft-deleted** (`deleted_at`). Old events still name their columns (R6), and a
  deleted template's columns are never served as live.

## R4. Column order: a rank, with `position` kept as a creation slot

- **Problem:** `unique (template_id, position)` makes every reorder rewrite several rows, and
  swapping two rows conflicts in the middle of a batch. VIII asks for fractional ranks.
- **Decision:** add `workflow_column.rank` (fractional-indexing, as for tasks) and order by
  `(rank, id)` everywhere. `position` stays unique but becomes a creation slot: a new column takes
  `max(position) + 1`, and slots are never reused, removed columns included. Moving a column
  writes one row.
- **Why not rebuild the table:** `workflow_column` is referenced by `task.column_id`. A rebuild
  works with `defer_foreign_keys`, but it rewrites the table every task points at, to gain nothing
  over an unused unique index. The migration test pins the slot rule.

## R5. Re-mapping tasks: one `column_move` work list, one job

Removing a column, changing a category, detaching, switching templates and re-linking all reduce
to the same thing: in project P, every task in column A must end up in column B (possibly A
itself, with a new category).

- **Decision:** a `column_move` table holds one row per (project, from-column) still to process:
  - `project_id`, `from_column_id`, `to_column_id`, `kind`, `actor_id`, `created_at`;
  - `kind` is `removed`, `category`, `detached` or `linked`.

  A worker on a new queue, `ppm-workflow`, takes the oldest rows and processes them.
- **Each chunk** (`WORKFLOW_MOVE_CHUNK = 200` tasks, in `(rank, id)` order) is read, then written
  in one batch of set-based statements, whatever the chunk size:
  1. the ancestor counter deltas (R8), summed per ancestor in one recursive-CTE `update`;
  2. one `update task … from json_each(?)` that sets the new column, rank and category;
  3. one `changeEventsForTasks` insert writing `task.moved` with `changes.reason = kind`.

  Statements 1 and 2 touch only tasks still in their pre-state (`column_id = from and
  status_category = <old>`). A batch is one serialised transaction, so statement 1 counts exactly
  the tasks statement 2 changes, and a concurrent drag or reorder is skipped, not double-counted.
  The event insert selects only tasks now at their new rank. Ranks are generated after the target
  column's last rank with `generateNKeysBetween`, which keeps the tasks' previous order (FR-015).
  For `category` (from = to), ranks don't change.
- **No notifications:** 006's fan-out turns `task.moved` into status notifications, so it skips
  any `task.moved` that has `changes.reason` (the spec has no notifications for workflow changes).
  My tasks are still refreshed. `label.*` and `project.workflow_changed` fall to the fan-out's
  `default: []`.
- **When a project's (from-column) row has no tasks left,** the row is deleted and the project
  gets a `WORKFLOW_CHANGED` live message. The worker loops up to `WORKFLOW_MAX_CHUNKS = 25` per
  message, then re-enqueues itself, the same pattern as 007's digest scan and the outbox drain.
  `scheduled()` wakes it when `column_move` rows are older than a minute, as it does for the
  outbox.
- **Starting a change** inserts the rows with `insert … select` over the projects linked to the
  template that have tasks in the column. A company template on 20,000 projects is one statement.
  Then one `{ kind: "move" }` message is sent. A failed send is recovered by the cron wake-up.
- **One change at a time per template:** starting a change while `column_move` rows exist for the
  template's columns (or the project's, for switch and re-link) answers
  `WORKFLOW_CHANGE_RUNNING`. Renames, recolours, icon changes, reorders and added columns don't
  move tasks and are always allowed.
- **Timing:** 10,000 tasks are 50 chunks. At a few hundred ms per batch, that's well inside the
  spec's 5 minutes. The bench test measures it.
- **Concurrency with people dragging:** the update's `column_id = from` guard skips tasks someone
  just moved, and the next chunk re-reads. Drops into a removed column are refused, because move
  targets must be live columns (R6). People can still drag tasks out of a column being removed.
- **Alternatives:**
  - One `UPDATE` per project: XVI requires chunked batches, and an unbounded write can exceed D1
    limits.
  - Durable Object workflows: more machinery than a queue loop.
  - Cloudflare Workflows: a new product and binding for one loop.

## R6. What the board and history show during and after a change

- **Live columns** are the project template's columns with `removed_at is null`. Only they accept
  new tasks and drops (`createTask`, `moveTask` and the column-page check gain
  `removed_at is null`).
- **Moving columns:** `GET /projects/{key}` returns `movingColumns`: the from-columns of this
  project's `column_move` rows (removed, or from its previous template) with `movingTo`. The board
  shows each one just before its target, with "Moving tasks to {target}…", and its tasks stay
  readable and draggable. The column-page endpoint accepts a moving column of the project.
- **Removed columns are soft-deleted** (`removed_at`, `removed_by`, `replaced_by`). Old
  `task.moved` events keep resolving to their names. Template deletion is soft too (R3).
- **History names:** today the timeline and activity look column names up among the project's
  *current* columns, so names from a previous template or a removed column show as "unknown". The
  timeline and activity responses gain `columns: { [id]: { name } }` for the column IDs their
  events reference. This is 006's `peopleAndColumns` approach, read in the same batch, so it costs
  no extra query. The web merges this with the project's columns.

## R7. Concurrent template edits

- **Decision:** `workflow_template.version` increases on every change to the template or its
  columns. Writes carry the version the editor loaded, and a mismatch answers `TEMPLATE_CHANGED`
  (409) with the current template. The editor reloads and says so (spec Communication).
- **The guard is part of the write batch** (`update workflow_template set version = version + 1
  where id = ? and version = ?`, and the other statements guarded on its `changes()`).
- **Why not last-write-wins per field:** a reorder computed against a stale list can put a column
  in the wrong place. A rename racing a removal is worse.

## R8. Keeping progress counters right

- **Facts:** `task.status_category` is copied from the column, and every ancestor's
  `descendant_done_count` counts done or cancelled descendants. Archiving subtracts a subtree's
  counts from its live ancestors, while counts inside an archived subtree stay as they are, ready
  for a restore (hierarchy.ts).
- **Decision:** a task in a chunk whose done-ness changes adds ±1 to every ancestor in its chain
  whose archived state matches the task's:
  - all ancestors for a live task;
  - only the archived ones, up to its archive root, for an archived task.

  One statement per chunk collects `(ancestor, delta)` with a recursive CTE over the chunk's
  tasks still in their pre-state, and applies the summed deltas (R5).
- **`moveTask` gains a guard:** its update also requires `status_category =` the category it read.
  Otherwise, someone dragging a task while a category re-map runs would add the same done delta
  as the worker.
- **Archived tasks and archived projects move too:** template edits apply to archived projects
  (spec Edge Cases), so restoring shows consistent columns.
- **Check:** a test helper recomputes every counter from scratch and compares it, after each
  re-map scenario and in the bench (SC-003).

## R9. Live updates for template changes

- **Facts:** there's one ProjectHub per project and no workspace channel. The web invalidates the
  project and its tasks on any ref-less message.
- **Decision:** a new ref-less `WORKFLOW_CHANGED` project message.
  - A change to a detached project's columns publishes directly.
  - A template change enqueues `{ kind: "announce", templateId, after }` on `ppm-workflow`. The
    worker publishes to `WORKFLOW_ANNOUNCE_PAGE = 100` linked projects per step, and re-enqueues
    itself for the rest.
  - The re-map worker publishes per project as each finishes.
- **Cost:** a company template on 20,000 projects means 20,000 hub calls for one rename, about
  200 queue steps. That's acceptable for a rare admin action. Skipping hubs nobody is connected to
  would need presence tracking, a later optimisation if the bill says so.

## R10. Events and the audit log

- **Decision:** template, column and label-deletion changes go to the **audit log**: `template.*`
  and `label.deleted`, plus `workflow.settings_changed` for defaults and the lock. They're admin
  actions, and the audit log already serves both deployment and workspace admins.
- **`project.workflow_changed`** is a project `change_event`, recording the switch, detach or
  re-link, the templates and the mapping.
- **`workflow.updated` isn't written to `change_event`.** Its `subject_type` CHECK allows only
  project and task, and `workspace_id` is required, which company templates don't have. Changing
  that means rebuilding the table every notification references. 011 (plugins) decides how
  `workflow.updated` is delivered and can derive it from the audit entries this feature writes.
  This is recorded in Complexity Tracking.
- **The audit table is rebuilt** (0006's pattern) to add the new actions and the target types
  `template` and `label`.

## R11. API shape

- Labels and workspace templates live under `/api/workspaces/{id}/…`, company templates under
  `/api/admin/templates…`.
- One template router serves both: `templateRoutes(scope)` takes a resolver that returns the
  template's scope after the access check (workspace admin, or deployment admin). A detached
  project's template is edited through the workspace routes by workspace admins.
- Project workflow changes:
  - `POST /projects/{key}/workflow` with `{ action: "detach" }` or
    `{ action: "link", templateId, mapping }`;
  - `GET /projects/{key}/workflow/preview?templateId=` gives the per-column task counts and the
    default mapping (FR-021).
- Confirmations read counts first:
  - `GET …/columns/{cid}/usage?category=` gives the tasks and projects affected;
  - `GET …/templates/{tid}` gives the usage counts.

## R12. Web structure

- **Sidebar:** Workflows and Labels are added for every member (read-only for Members where the
  spec says so). Admin gets "Workflows". Project settings gain a Workflow section.
- **One `TemplateEditor` component** serves company templates, workspace templates and a detached
  project's columns. It uses a dnd-kit sortable list with keyboard sorting and announcements, as on
  the board, plus "Move up" and "Move down" buttons, so no one needs dragging.
- **The label picker** is a Base UI combobox, like `PeoplePicker`, with "Create label {name}" as
  the last option when nothing matches.

## R13. Tests

- **Unit:** label name keys, the colour and icon lists against the migration CHECKs, the default
  mapping (FR-021), the template scope resolver.
- **Server (workerd):**
  - every endpoint's rules and errors;
  - the guarded limits;
  - the version conflict;
  - each re-map kind, including concurrent drags and archived subtrees, with the counter check
    (R8);
  - the worker's re-enqueue and the cron wake-up;
  - announce paging;
  - history names after removal and switch;
  - budgets (`expectBudget`) and the isolation matrix.
- **Bench:** a 10,000-task column removal, timed against SC-003's 5 minutes, and a company
  template rename across 2,000 projects.
- **Web (jsdom):** the label picker, the editor's keyboard reordering, the confirmations, the
  mapping dialog.
- **E2E (three browsers):** label a task; create a template, make it the default and create a
  project; remove a column with tasks; detach and re-link; keyboard-only paths; axe on every new
  page.
