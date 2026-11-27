# Data Model: Projects and Tasks

Feature 003 adds five tables in migration `apps/server/migrations/0003_projects_tasks.sql`. They
are our own `[OWN]` tables, in 001's conventions: snake_case, text IDs from `newId()` (32 base62
characters), epoch-millisecond integer timestamps, fixed enums enforced by `CHECK`. 001's model
([../001-setup-signin-workspaces/data-model.md](../001-setup-signin-workspaces/data-model.md)) and
002's two `user` columns are unchanged.

Every list of allowed values below lives once in `packages/shared` and is checked against the
migration by a test, as 002 did for themes and accents.

## `workflow_template`

| Column | Type | Rules |
|---|---|---|
| `id` | text PK | |
| `workspace_id` | text, null | `references organization(id)`. Null for deployment-wide templates (constitution XVI). 003 has only the starter, which is deployment-wide. |
| `name` | text not null | 1–80 characters |
| `created_at` | integer not null | |

Seeded by the migration with the fixed ID `wft_starter`, named "Starter".

## `workflow_column`

| Column | Type | Rules |
|---|---|---|
| `id` | text PK | |
| `template_id` | text not null | `references workflow_template(id)` |
| `name` | text not null | 1–40 characters |
| `category` | text not null | `check (category in ('backlog', 'todo', 'in_progress', 'done', 'cancelled'))` |
| `position` | integer not null | Order within the template. Columns are few and rarely reordered, so an integer is fine here; fractional ranks are for tasks. `unique (template_id, position)` |
| `color` | text not null | A design-token name, e.g. `neutral`; never a raw colour (002 ui-contract) |

Seeded rows: `wfc_todo` "To Do" (todo, 1), `wfc_in_progress` "In Progress" (in_progress, 2),
`wfc_done` "Done" (done, 3). The names are seed data, shown as stored; renaming them comes with
template management.

## `project`

| Column | Type | Rules |
|---|---|---|
| `id` | text PK | |
| `workspace_id` | text not null | `references organization(id)` |
| `key` | text not null | `check (key glob '[A-Z][A-Z0-9]*' and length(key) between 2 and 6)`. `unique (workspace_id, key)`, archived projects included. Never changes (FR-002). |
| `name` | text not null | 1–80 characters, trimmed |
| `description` | text, null | up to 2,000 characters |
| `template_id` | text not null | `references workflow_template(id)`. Linked, not copied (XVI). |
| `next_task_number` | integer not null default 1 | |
| `show_subtasks_on_board` | integer not null default 0 | `check (… in (0, 1))` |
| `created_by` | text not null | `references user(id)` |
| `created_at`, `updated_at` | integer not null | |
| `archived_at` | integer, null | |
| `archived_by` | text, null | `references user(id)`; both set or both null (`CHECK`) |

Index: `(workspace_id, archived_at, name)` for the project list.

## `task`

| Column | Type | Rules |
|---|---|---|
| `id` | text PK | |
| `workspace_id` | text not null | Copied from the project; every query filters by it (constitution VI) |
| `project_id` | text not null | `references project(id)` |
| `number` | integer not null | `unique (project_id, number)`. Never reused (FR-007). |
| `title` | text not null | 1–300 characters, trimmed |
| `description` | text not null default '' | Markdown, up to 50,000 characters |
| `column_id` | text not null | `references workflow_column(id)`; must belong to the project's template (checked by the write) |
| `status_category` | text not null | Copied from the column on every status change (research R7). Same `CHECK` as `workflow_column.category`. |
| `rank` | text not null | Fractional key within the column (research R3). Order is `(rank, id)`. |
| `priority` | text not null default 'none' | `check (priority in ('none', 'low', 'medium', 'high', 'urgent'))` |
| `due_date` | text, null | `YYYY-MM-DD`, `check (due_date is null or due_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')` |
| `parent_id` | text, null | `references task(id)`. The only source of truth for the hierarchy (XII). |
| `depth` | integer not null default 1 | `check (depth between 1 and 5)`; derived from `parent_id`, kept in step by every write that changes it (research R5) |
| `descendant_count` | integer not null default 0 | Non-archived descendants (research R6) |
| `descendant_done_count` | integer not null default 0 | Of those, in a done or cancelled column |
| `created_by`, `updated_by` | text not null | `references user(id)` |
| `created_at`, `updated_at` | integer not null | |
| `archived_at` | integer, null | |
| `archived_by` | text, null | |
| `archive_root_id` | text, null | The task whose archiving archived this one (itself for the root). Restoring the root restores exactly the rows with its ID (FR-026). |

Indexes:

- `(project_id, column_id, archived_at, depth, rank, id)`: board column pages, with or without
  subtasks
- `(parent_id, archived_at)`: children and the recursive subtree
- `(project_id, archived_at, status_category)`: open-task counts on the workspace home
- `(project_id, archived_at)` with `archived_at is not null`, newest first: the project's archive

Rules enforced by the writes, not only by the UI:

- A subtask is in its parent's project, and its `depth` is the parent's plus one, never above 5.
- A task never sits under itself or a descendant (the write's own `NOT EXISTS` guard, research R5).
- A task can't be restored while its parent is archived.
- Nothing in an archived project or workspace changes.

## `task_assignee`

| Column | Type | Rules |
|---|---|---|
| `task_id` | text not null | `references task(id)` |
| `user_id` | text not null | `references user(id)` |
| `assigned_by` | text not null | `references user(id)` |
| `assigned_at` | integer not null | |

`primary key (task_id, user_id)`; index `(user_id)` for a later "My tasks". Only people who are
members of the workspace when assigned (or deployment admins) can be added. Removing someone from
the workspace (001) leaves the row; the UI marks them as no longer in the workspace.

## `change_event` (the outbox, constitution IV)

| Column | Type | Rules |
|---|---|---|
| `id` | text PK | Also the idempotency key for later delivery |
| `workspace_id` | text not null | |
| `project_id` | text, null | |
| `subject_type` | text not null | `check (subject_type in ('project', 'task'))` |
| `subject_id` | text not null | |
| `sequence` | integer not null | Per subject, `COALESCE(MAX(sequence), 0) + 1` computed in the same statement. `unique (subject_type, subject_id, sequence)`. |
| `action` | text not null | `project.created`, `project.updated`, `project.archived`, `project.restored`, `task.created`, `task.updated`, `task.moved`, `task.reparented`, `task.archived`, `task.restored`, `task.assignees_changed`. **No `CHECK`**: the list grows with each feature and SQLite can only change a `CHECK` by rebuilding the table. It's validated in `packages/shared` instead (research R8). |
| `actor_id` | text not null | `references user(id)` |
| `via` | text not null | `check (via in ('app', 'api', 'mcp', 'plugin'))` |
| `changes` | text not null | JSON object of the changed fields and their new values, IDs only for references |
| `created_at` | integer not null | |
| `delivered_at` | integer, null | Set by the future dispatcher |

Index: `(delivered_at, created_at)` for the future dispatcher; `(subject_type, subject_id,
sequence)` from the unique constraint.

Every write to `project`, `task` or `task_assignee` inserts its `change_event` rows in the same
`batch()`. A test asserts this for every endpoint.

## Browser-only state (not data of record)

| Where | Key | Value |
|---|---|---|
| `localStorage` | `ppm.project.<workspaceId>.<KEY>.view` | `board` or `list` (keyed by the key, which never changes, so the redirect needs no fetch) |
| `localStorage` | `ppm.project.<projectId>.expanded` | JSON array of task IDs expanded in the list view (collapsed by default) |

## State transitions

- **Task status:** any column to any column of the project's template. Moving a task with open
  descendants into a done-category column needs the person's confirmation in the UI (FR-019); the
  API accepts it either way and never changes the descendants.
- **Archive:** active → archived (with its non-archived descendants, sharing `archive_root_id`)
  → active again by restoring the root. A descendant archived earlier on its own keeps its own
  root and stays archived.
- **Project:** active ↔ archived, by workspace admins only. Archiving doesn't touch task rows; tasks
  of an archived project are read-only through the project's state.

## Generated types

`apps/server/src/db/types.ts` is regenerated with `pnpm db:types` after the migration. Every new
enum column gets an override in `apps/server/.kysely-codegenrc.json` first, as 002 did for
`user.theme`.
