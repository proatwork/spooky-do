# Data Model: Labels and Workflow Templates

Migration `apps/server/migrations/0007_labels_workflows.sql`, forward-only. Conventions as in 003:
`newId()` text IDs, epoch-millisecond integers, CHECK lists equal to the lists in
`packages/shared/src/workflows.ts` (asserted by a schema test). Types are regenerated with
`pnpm db:types`.

## Shared constants (`packages/shared/src/workflows.ts`)

| Name | Value |
|---|---|
| `COLOR_PRESETS` | `neutral`, then 002's `ACCENTS` (graphite, blue, indigo, violet, rose, orange, green, teal) |
| `COLUMN_ICONS` | `circle-dashed`, `circle`, `circle-half`, `circle-check`, `circle-x`, `eye`, `flag`, `clock`, `pause`, `rocket`, `bug`, `inbox`, `star` |
| `DEFAULT_ICON` | backlog → `circle-dashed`, todo → `circle`, in_progress → `circle-half`, done → `circle-check`, cancelled → `circle-x` |
| `MAX_LABEL_NAME_LENGTH` | 40 |
| `MAX_LABELS_PER_WORKSPACE` | 200 |
| `MAX_LABELS_PER_TASK` | 20 |
| `MAX_TEMPLATE_NAME_LENGTH` | 80 (003) |
| `MAX_COLUMN_NAME_LENGTH` | 40 (003) |
| `MAX_COLUMNS_PER_TEMPLATE` | 20 |
| `MAX_TEMPLATES_PER_SCOPE` | 50 (per workspace; 50 company templates) |
| `COLUMN_MOVE_KINDS` | `removed`, `category`, `detached`, `linked` |
| `WORKFLOW_MOVE_CHUNK` | 200 tasks per batch (research R5) |
| `WORKFLOW_MAX_CHUNKS` | 25 per queue message (research R5) |
| `WORKFLOW_ANNOUNCE_PAGE` | 100 projects per step (research R9) |

`labelNameKey(name)` = `name.trim().normalize("NFKC").toLowerCase()`; the same function names
templates' `name_key`.

## New tables

### `label`

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key |
| `workspace_id` | text | references `organization (id)` |
| `name` | text | trimmed, `check (length(name) between 1 and 40)` |
| `name_key` | text | `labelNameKey(name)`; `unique (workspace_id, name_key)` (spec FR-001) |
| `color` | text | `check (color in (<COLOR_PRESETS>))` |
| `created_by` | text | references `user (id)` |
| `created_at`, `updated_at` | integer | |

At most 200 per workspace, enforced by a guarded insert (research R1).

### `task_label`

| Column | Type | Rules |
|---|---|---|
| `task_id` | text | references `task (id)`; part of the primary key |
| `label_id` | text | references `label (id)`; part of the primary key |
| `added_by` | text | references `user (id)` |
| `added_at` | integer | |

Index `task_label_label_idx (label_id)` for use counts and deletion. At most 20 per task, enforced
by a guarded insert. The workspace is the task's and the label's, and the insert checks they're the
same (constitution VI).

### `workspace_workflow`

| Column | Type | Rules |
|---|---|---|
| `workspace_id` | text | primary key, references `organization (id)` |
| `default_template_id` | text | references `workflow_template (id)`; null = the company default (FR-017) |
| `allow_detach` | integer | `check (allow_detach in (0, 1))`, default `1` (FR-022) |
| `updated_at` | integer | |
| `updated_by` | text | references `user (id)` |

No row means "company default, detaching allowed".

### `column_move` (re-mapping work list, research R5)

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key |
| `project_id` | text | references `project (id)` |
| `from_column_id` | text | references `workflow_column (id)` |
| `to_column_id` | text | references `workflow_column (id)`; equals `from_column_id` for `category` |
| `kind` | text | `check (kind in ('removed', 'category', 'detached', 'linked'))` |
| `actor_id` | text | references `user (id)`; who started the change, for the task events |
| `via` | text | `check (via in ('app', 'api', 'mcp', 'plugin'))` |
| `created_at` | integer | |

- `unique (project_id, from_column_id)`: one pending move per column per project.
- Index `column_move_created_idx (created_at)` for the worker and the cron wake-up.
- Rows are deleted as each project's column empties.

## Changed tables

### `workflow_template` (003)

| New column | Type | Rules |
|---|---|---|
| `project_id` | text | references `project (id)`; set only on a detached project's own template (research R3) |
| `name_key` | text | `labelNameKey(name)`; backfilled |
| `version` | integer | `not null default 1`; increases on every change to the template or its columns (research R7) |
| `created_by` | text | references `user (id)`; null for the seeded starter |
| `updated_at` | integer | `not null default 0` |
| `updated_by` | text | references `user (id)` |
| `deleted_at` | integer | soft delete (research R3) |

- **Scope:**
  - company: `workspace_id is null and project_id is null`;
  - workspace: `workspace_id is not null and project_id is null`;
  - detached: `project_id is not null` (and then `workspace_id` is the project's).
- **Names:** unique index
  `workflow_template_name_idx on workflow_template (coalesce(workspace_id, ''), name_key) where project_id is null and deleted_at is null`.
- **Detached lookup:** index `workflow_template_project_idx (project_id) where project_id is not null`.

### `workflow_column` (003)

| New column | Type | Rules |
|---|---|---|
| `icon` | text | `not null default 'circle'`; validated against `COLUMN_ICONS` by the API; backfilled from `DEFAULT_ICON` by category |
| `rank` | text | fractional rank; backfilled from `position` (`a0`, `a1`, `a2` for the starter); order is `(rank, id)` (research R4) |
| `removed_at` | integer | soft delete (FR-023) |
| `removed_by` | text | references `user (id)` |
| `replaced_by` | text | references `workflow_column (id)`: where its tasks went |

- **`position` becomes a creation slot:** a new column takes `max(position) + 1`, removed columns
  keep theirs, and the unique index stays (research R4).
- **`color`** is validated against `COLOR_PRESETS` by the API (existing rows are `neutral`).
- **Live columns:** `removed_at is null`. A template keeps 1–20 live columns (FR-011).
- **Order index:** `workflow_column_template_idx (template_id, removed_at, rank, id)`.

### `deployment_settings` (001)

| New column | Type | Rules |
|---|---|---|
| `default_template_id` | text | null by default; null means `wft_starter`. SQLite can't add a `references` column with a non-null default. References `workflow_template (id)` (FR-017) |

### `audit_log_entry` (rebuilt, 0006's pattern)

- **New actions:** `template.created`, `template.updated`, `template.deleted`,
  `template.column_added`, `template.column_updated`, `template.column_removed`,
  `workflow.settings_changed` (a default or the lock), `label.deleted`.
- **New target types:** `template`, `label`.
- **Contents:** `workspace_id` is set for workspace templates, labels and workspace settings, and
  null for company templates. `details` holds what changed, e.g.
  `{ column: { id, name }, from: { category }, to: { category }, tasks, projects }`.

### `change_event` (003)

No schema change. New actions in `CHANGE_ACTIONS`:

| Action | Subject | `changes` |
|---|---|---|
| `label.attached` | task | `{ labelId, name, color }` |
| `label.detached` | task | `{ labelId, name, color }` |
| `project.workflow_changed` | project | `{ kind: "detached" \| "linked", fromTemplateId, toTemplateId, mapping: { [fromColumnId]: toColumnId } }` |

`task.moved` written by the re-map worker adds `reason` (`removed`, `category`, `detached`,
`linked`) beside 003's `{ columnId, rank, fromColumnId }`, and is attributed to `column_move.actor_id`
and `column_move.via`.

## Backfill and seed (in the migration)

- **The starter template:** `name_key = 'starter'` and `updated_at = 0`. Its columns get ranks
  `a0`, `a1`, `a2` and icons `circle`, `circle-half`, `circle-check`.
- **`deployment_settings.default_template_id`** stays null, which reads as `wft_starter`.
- **No `workspace_workflow` rows:** every workspace falls back to the company default, which is
  today's behaviour.

## Derived values (not stored)

- **A template's use:** `count(*) from project where template_id = ?` (archived included), and for
  company templates `count(distinct workspace_id)`.
- **A workspace's default:** `workspace_workflow.default_template_id`, else
  `deployment_settings.default_template_id`, else `wft_starter`.
- **Template lists:** the lists, the new-project picker, the default select and `TEMPLATE_LIMIT`
  leave out detached project templates (`project_id is not null`) and deleted ones.
- **A label's use:** live tasks, via `count(*) from task_label join task …` with
  `archived_at is null`.
- **A project's moving columns:** `column_move` rows for the project, joined to their from-columns.

## State: a column's life

```text
live ──remove (empty)──────────────▶ removed
live ──remove (with tasks)──▶ removed + column_move rows ──last row done──▶ removed (no rows)
```

A removed column stays visible on a project's board only while that project has a `column_move`
row for it.
