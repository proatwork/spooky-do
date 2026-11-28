# Data Model: Board and Task UI Refresh

**No schema changes.** No migration, no new table or column (spec: due date only, no start
date). Feature 003's and 004's tables are unchanged.

## Change records

`task.created` (feature 003 data-model.md `change_event`) may now carry more fields, when the task
was created with them from the new-task dialog (research R6):

| Action | `changes` |
|---|---|
| `task.created` | `{ title, columnId, parentId, rank }` as in 003, plus `priority`, `dueDate`, `assigneeIds` and `descriptionSet: true` when given. "Given" means different from a task created without it: `priority: "none"`, `dueDate: null`, `assigneeIds: []` and an empty description aren't recorded |

| `project.created` | `{ key, name, description }` as in 003, plus `showSubtasksOnBoard: true` (research R13) |

The description itself isn't recorded, as for 003's `task.updated` (`descriptionChanged`). The
timeline keeps reading `task.created` as "{person} created this task".

## New-project default

`project.show_subtasks_on_board` is `1` for projects created from this feature on, set by the
insert (research R13). The column's SQL default stays `0` and is never relied on; existing
projects keep their value (spec FR-016a).

## Derived values

- **Column total:** the number of live tasks in a column under the project's
  `show_subtasks_on_board` setting (research R7). Computed on read, never stored.

## Browser state

| Key | Value | Scope |
|---|---|---|
| `ppm.sidebar.groups` | `{ "overview": boolean, "projects": boolean }`, true = collapsed | This browser, all workspaces (FR-017) |
| `ppm.newTask.createMore` | `"1"` when ticked, absent otherwise | This browser (FR-011) |
| URL `?task={KEY-n}` | The task open in the drawer | Shareable (FR-004) |

Feature 003's `ppm.project.{workspaceId}.{KEY}.view` still remembers board or list for the
project's own entry point. Task links (`/t/{KEY-n}`) open the full page and don't read it; a
`?task=` link opens the view it names.
