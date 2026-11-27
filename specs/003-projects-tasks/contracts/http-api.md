# HTTP API: feature 003

The living API contract is [../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md)
(constitution III: one contract). **The first implementation task copies the sections below into
that file**, so `test/budgets/coverage.test.ts` then demands a budget assertion for every new
endpoint before it's built. Base path, authentication, CSRF and error shape are as in 001.

## New error codes

| Code | HTTP | When |
|---|---|---|
| `PROJECT_KEY_TAKEN` | 409 | The key is used by another project in the workspace, archived ones included. `details: { key, projectName }` |
| `PROJECT_ARCHIVED` | 409 | A write to a project (or its tasks) while the project is archived |
| `HIERARCHY_TOO_DEEP` | 422 | Creating or moving a task would go past 5 levels. `details: { atRef }`, the task already at the limit |
| `HIERARCHY_CYCLE` | 422 | Moving a task under itself or one of its descendants |
| `PARENT_ARCHIVED` | 409 | Creating under, moving under, or restoring below an archived task. `details: { parentRef }` |
| `NOT_A_MEMBER` | 422 | Assigning someone who isn't a member of the workspace. `details: { userIds }` |

Viewers get `FORBIDDEN` for every write; people outside the workspace get `NOT_FOUND`, as in 001.

## Shapes

**Project:** `{ id, key, name, description, templateId, showSubtasksOnBoard, createdBy, createdAt,
updatedAt, archivedAt, archivedBy, openTaskCount? }`. `openTaskCount` only in the list.

**Column:** `{ id, name, category, color }`, in template order.

**Task:** `{ id, ref, number, projectId, title, description?, columnId, statusCategory, rank,
priority, dueDate, parentId, depth, ancestors: [{ id, ref, number, title }], progress: { done,
total }, assignees: [{ userId, name, image, inWorkspace }], createdBy, createdAt, updatedBy,
updatedAt, archivedAt, archivedBy }`. `ref` is `KEY-number`. `ancestors` is ordered from the
top-level task down (constitution XII). `description` is left out of page responses and included
when one task is opened.

**Page:** `{ items: [...], nextCursor: string | null }`, 50 items per page. Cursors are opaque.

## Projects

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/projects?archived` | viewer | `archived=true` lists archived projects | `[Project]` with `openTaskCount`, by name | — | 3 |
| `POST /workspaces/{id}/projects` | member | `{ name, key, description? }` | 201 `{ project, columns }` | `PROJECT_KEY_TAKEN`, `VALIDATION_FAILED`, `WORKSPACE_ARCHIVED` | 3 |
| `GET /workspaces/{id}/projects/{key}` | viewer | — | `{ project, columns, taskCount }` (`taskCount`: live tasks, for the archive confirmation) | — | 3 |
| `PATCH /workspaces/{id}/projects/{key}` | member | `{ name?, description?, showSubtasksOnBoard? }` | `{ project }` | `PROJECT_ARCHIVED` | 4 |
| `POST /workspaces/{id}/projects/{key}/archive` | admin | — | `{ project, taskCount }` | — | 4 |
| `POST /workspaces/{id}/projects/{key}/restore` | admin | — | `{ project }` | — | 4 |

## Tasks

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks?cursor` | viewer | — | `Page<Task>` ordered by `(rank, id)`. Top-level only unless `showSubtasksOnBoard`. | — | 3 |
| `GET /workspaces/{id}/projects/{key}/tasks?parent&sort&order&cursor` | viewer | `parent=root` or a task `ref`; `sort` = `number`, `title`, `status`, `priority` or `dueDate` | `Page<Task>`: the children of `parent`, sorted among themselves | — | 3 |
| `GET /workspaces/{id}/projects/{key}/archive?cursor` | viewer | — | `Page<{ task, archivedByName, archivedSubtaskCount }>` of archive roots, newest first | — | 3 |
| `POST /workspaces/{id}/projects/{key}/tasks` | member | `{ title, columnId?, parent?, before?, after? }`. `columnId` defaults to the first column; `parent` is a ref; `before`/`after` are refs of neighbours in the column (default: last). | 201 `{ task }` | `HIERARCHY_TOO_DEEP`, `PARENT_ARCHIVED`, `PROJECT_ARCHIVED` | 4 |
| `GET /workspaces/{id}/tasks/{ref}` | viewer | — | `{ task, projectArchived }`: the task with `description` and `ancestors`, and whether its project is archived (for the read-only banner) | — | 4 |
| `PATCH /workspaces/{id}/tasks/{ref}` | member | `{ title?, description?, priority?, dueDate? }` (`dueDate: null` clears it) | `{ task }` | `PROJECT_ARCHIVED` | 4 |
| `PUT /workspaces/{id}/tasks/{ref}/assignees` | member | `{ userIds: [...] }`, the whole set | `{ task }` | `NOT_A_MEMBER` | 4 |
| `POST /workspaces/{id}/tasks/{ref}/move` | member | `{ columnId, before?, after? }` (refs of the new neighbours) | `{ task }` | `PROJECT_ARCHIVED` | 4 |
| `POST /workspaces/{id}/tasks/{ref}/reparent` | member | `{ parent: ref \| null }` | `{ task }`; emits `task.reparented` | `HIERARCHY_CYCLE`, `HIERARCHY_TOO_DEEP`, `PARENT_ARCHIVED` | 5 |
| `POST /workspaces/{id}/tasks/{ref}/archive` | member | — | `{ archivedCount }`, the task and its non-archived descendants | `PROJECT_ARCHIVED` | 5 |
| `POST /workspaces/{id}/tasks/{ref}/restore` | member | — | `{ restoredCount }` | `PARENT_ARCHIVED` | 5 |

Notes:

- **Done with open subtasks:** `move` into a done-category column never needs a flag; the
  confirmation is the UI's job (FR-019), and descendants are never changed.
- **Change records:** every write also inserts its `change_event` rows in the same atomic batch
  (data-model.md). Responses don't include them.
- **Tasks in an archived project** can be read; every write answers `PROJECT_ARCHIVED`.
- **Refs are case-insensitive on input** (`eng-42` finds `ENG-42`) and always returned upper-case.

## Live updates

`GET /ws/project/{workspaceId}/{projectId}` upgrades to a WebSocket. Budget 3 (session, workspace
access, project check). See [live-channel.md](./live-channel.md).
