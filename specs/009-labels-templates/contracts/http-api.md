# HTTP API: feature 009

The living API contract is [../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md)
(constitution III). **The first implementation task copies the sections below into it** under a
new "Labels and workflows (feature 009)" heading, so the budget coverage test asks for a budget
test for each new endpoint before it's built. Base path, authentication, CSRF and the error shape
are as in 001. Viewers get `FORBIDDEN` for every write. People outside the workspace get
`NOT_FOUND`. Writes in an archived workspace get `WORKSPACE_ARCHIVED`.

## Shapes

- **Label:** `{ id, name, color, taskCount? }`. `taskCount` (live tasks) appears only in the list.
- **Column** (003, extended): `{ id, name, category, color, icon }`, in `(rank, id)` order.
- **MovingColumn:** `{ id, name, category, color, icon, movingTo }`. `movingTo` is a live column's
  id.
- **Template:**
  - `{ id, name, scope: "company" | "workspace" | "project", version, columns: [Column], movingColumns: [MovingColumn],
    isCompanyDefault, isWorkspaceDefault?, usage: { projects, workspaces? } }`.
  - `usage.workspaces` appears only for company templates.
  - `isWorkspaceDefault` appears when read through a workspace route.
- **WorkflowSettings:** `{ defaultTemplateId, inheritsCompanyDefault, allowDetach }`.
- **Task** (003, extended): gains `labelIds: string[]`, sorted by label name on the client.
- **Project read** (003, extended): `GET /projects/{key}` gains a top-level `template: { id, name,
  scope }` beside `project`. `scope` is `project` when the project has its own columns.
- **TimelinePage** (004, extended): gains `columns: { [columnId]: { name } }` for every column its
  entries reference (research R6).

## Labels

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/labels` | viewer | — | `{ labels: [Label] }` with `taskCount`, by name | — | 3 |
| `POST /workspaces/{id}/labels` | member | `{ name, color? }` (`color` defaults to `neutral`) | 201 `{ label }` | `LABEL_NAME_TAKEN`, `LABEL_LIMIT`, `VALIDATION_FAILED` | 4 |
| `PATCH /workspaces/{id}/labels/{labelId}` | member | `{ name?, color? }` | `{ label }` | `LABEL_NAME_TAKEN`, `VALIDATION_FAILED` | 4 |
| `DELETE /workspaces/{id}/labels/{labelId}` | admin | — | `{ removedFrom }` (tasks it was on) | — | 4 |
| `PUT /workspaces/{id}/tasks/{ref}/labels/{labelId}` | member | — | `{ task }`; adding a label it has already is a no-op | `TASK_LABEL_LIMIT`, `PROJECT_ARCHIVED` | 5 |
| `DELETE /workspaces/{id}/tasks/{ref}/labels/{labelId}` | member | — | `{ task }`; removing one it lacks is a no-op | `PROJECT_ARCHIVED` | 5 |

Labels and tasks of another workspace answer `NOT_FOUND`. Add and remove publish `TASK_UPDATED`
and write `label.attached` / `label.detached`. Delete writes the `label.deleted` audit entry.

## Workspace templates and settings

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/templates` | viewer | — | `{ templates: [Template], settings: WorkflowSettings }`: the workspace's templates, then the company's, each by name | — | 3 |
| `POST /workspaces/{id}/templates` | admin | `{ name, fromTemplateId }` (a template visible here) | 201 `{ template }` | `TEMPLATE_NAME_TAKEN`, `TEMPLATE_LIMIT`, `VALIDATION_FAILED` | 5 |
| `GET /workspaces/{id}/templates/{tid}` | viewer | — | `{ template }` (workspace, company, or this workspace's detached project's) | — | 3 |
| `PATCH /workspaces/{id}/templates/{tid}` | admin | `{ name, version }` | `{ template }` | `TEMPLATE_CHANGED` (`details.template`), `TEMPLATE_NAME_TAKEN`, `FORBIDDEN` for company templates | 5 |
| `DELETE /workspaces/{id}/templates/{tid}` | admin | — | 204 | `TEMPLATE_IN_USE` (`details: { projects: [{ key, name }], isDefault }`) | 5 |
| `POST /workspaces/{id}/templates/{tid}/columns` | admin | `{ name, category, color?, icon?, after?: columnId \| null, version }` (`after: null` = first; omitted = last) | 201 `{ template }` | `COLUMN_LIMIT`, `TEMPLATE_CHANGED`, `VALIDATION_FAILED` | 5 |
| `PATCH /workspaces/{id}/templates/{tid}/columns/{cid}` | admin | `{ name?, category?, color?, icon?, after?: columnId \| null, version }` | `{ template }`; a category change crossing done starts a `category` re-map | `TEMPLATE_CHANGED`, `WORKFLOW_CHANGE_RUNNING`, `VALIDATION_FAILED` | 6 |
| `DELETE /workspaces/{id}/templates/{tid}/columns/{cid}` | admin | `{ targetColumnId?, version }` (required when the column has tasks) | `{ template }`; starts a `removed` re-map when it has tasks | `LAST_COLUMN`, `COLUMN_TARGET_REQUIRED`, `TEMPLATE_CHANGED`, `WORKFLOW_CHANGE_RUNNING` | 6 |
| `GET /workspaces/{id}/templates/{tid}/columns/{cid}/usage?category` | viewer | `category`: the planned new category | `{ tasks, projects, crossesDone }` | — | 3 |
| `PUT /workspaces/{id}/workflow-settings` | admin | `{ defaultTemplateId?: string \| null, allowDetach? }` (`null` = use the company default) | `{ settings }` | `VALIDATION_FAILED` (template not visible here) | 4 |

- **Re-map triggers:** any category change also updates the tasks' status category through a
  `category` re-map. Only one that crosses done needs the confirmation (FR-013).
- **Company templates:** column writes on a company template through these routes answer
  `FORBIDDEN`.
- **Detached templates:** a detached project's template (`scope: "project"`) is edited through
  these routes, but not renamed or deleted (`FORBIDDEN`). It goes away when the project is linked.

## Company templates (deployment admins)

The same shapes and rules under `/admin`. All are `requireDeploymentAdmin`.

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /admin/templates` | — | `{ templates: [Template], settings: WorkflowSettings }` (the company default is the template with `isCompanyDefault`) | — | 3 |
| `POST /admin/templates` | `{ name, fromTemplateId }` (a company template) | 201 `{ template }` | as workspace | 5 |
| `GET /admin/templates/{tid}` | — | `{ template }` | — | 3 |
| `PATCH /admin/templates/{tid}` | `{ name, version }` | `{ template }` | as workspace | 5 |
| `DELETE /admin/templates/{tid}` | — | 204 | `TEMPLATE_IN_USE` (`details: { projects, workspaces, isDefault }`; counts only) | 5 |
| `POST /admin/templates/{tid}/columns` | as workspace | 201 `{ template }` | as workspace | 5 |
| `PATCH /admin/templates/{tid}/columns/{cid}` | as workspace | `{ template }` | as workspace | 6 |
| `DELETE /admin/templates/{tid}/columns/{cid}` | as workspace | `{ template }` | as workspace | 6 |
| `GET /admin/templates/{tid}/columns/{cid}/usage?category` | — | `{ tasks, projects, workspaces, crossesDone }` | — | 3 |
| `PUT /admin/workflow-settings` | `{ defaultTemplateId }` (a company template) | `{ defaultTemplateId }` | `VALIDATION_FAILED` | 4 |

## Projects (003, extended)

| Method and path | Role | Change | Budget |
|---|---|---|---|
| `POST /workspaces/{id}/projects` | member | Gains `templateId?`, a template visible in the workspace. It defaults to the workspace default. | 4 (was 3; the default is resolved in the same batch, and the template's visibility is checked) |
| `GET /workspaces/{id}/projects/{key}` | viewer | Adds `project.template` and `movingColumns: [MovingColumn]`. Columns gain `icon`, and only live columns are listed. | 3 (unchanged) |
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks` | viewer | Also accepts a moving column of this project. Tasks gain `labelIds`. | 3 (unchanged) |
| `POST /workspaces/{id}/tasks/{ref}/move` | member | A removed or moving column answers `COLUMN_REMOVING`. | 4 (unchanged) |
| `POST /workspaces/{id}/projects/{key}/tasks` | member | A removed column answers `COLUMN_REMOVING`. | 4 (unchanged) |
| `GET /workspaces/{id}/projects/{key}/workflow/preview?templateId` | admin | `{ columns: [{ id, name, category, tasks }], target: Template, mapping: { [fromColumnId]: toColumnId } }` with the default mapping (FR-021). Without `templateId`, it previews detaching: an identity mapping onto copies. | 4 (the project's columns, then the target template) |
| `POST /workspaces/{id}/projects/{key}/workflow` | admin | `{ action: "detach" }` or `{ action: "link", templateId, mapping }`. `mapping` must cover every live and moving column of the project and point at the target's live columns. Answers `{ project, columns, movingColumns }`, writes `project.workflow_changed`, and starts the re-map. Errors: `DETACH_LOCKED`, `WORKFLOW_CHANGE_RUNNING`, `VALIDATION_FAILED` (incomplete mapping), `PROJECT_ARCHIVED`, `TEMPLATE_CHANGED` (the project's or the target's template changed since the preview). | 6 |

Task pages elsewhere (list tree, My tasks, the task detail) gain `labelIds` with the budget
unchanged.

## Timeline and activity (004, extended)

| Method and path | Change | Budget |
|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/timeline` | `TimelinePage.columns`. Entries for `label.attached`, `label.detached`, and `task.moved` with `reason`. | 4 (unchanged; the names come in the same batch) |
| `GET /workspaces/{id}/projects/{key}/activity` | The same, plus `project.workflow_changed`. | 4 (unchanged) |

## New error codes

| Code | Status |
|---|---|
| `LABEL_NAME_TAKEN` | 409 |
| `LABEL_LIMIT` | 409 |
| `TASK_LABEL_LIMIT` | 409 |
| `TEMPLATE_NAME_TAKEN` | 409 |
| `TEMPLATE_LIMIT` | 409 |
| `TEMPLATE_IN_USE` | 409 |
| `TEMPLATE_CHANGED` | 409 |
| `COLUMN_LIMIT` | 409 |
| `LAST_COLUMN` | 409 |
| `COLUMN_TARGET_REQUIRED` | 422 |
| `COLUMN_REMOVING` | 409 |
| `WORKFLOW_CHANGE_RUNNING` | 409 |
| `DETACH_LOCKED` | 409 |

## Live channel (001's live-channel.md, extended)

- **Project hub:** a new ref-less message, `WORKFLOW_CHANGED { at, projectId, projectKey }`. It is
  published when:
  - the project's template or its own columns change (through the announce job, research R9);
  - a re-map of the project finishes;
  - the project's workflow is switched, detached or linked.

  Clients refetch the project and its tasks.
- **Label add and remove** use the existing `TASK_UPDATED`.

## Queue

`ppm-workflow` (producer binding `WORKFLOW_QUEUE`, DLQ `ppm-workflow-dlq`, concurrency 1). Its
messages are:

- `{ kind: "move" }`, which drains `column_move`;
- `{ kind: "announce", templateId, after: projectId | null }`.

The minute cron sends a `move` when `column_move` has rows older than 60 seconds.
