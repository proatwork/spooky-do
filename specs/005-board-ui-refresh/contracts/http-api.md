# HTTP API: feature 005

Additive changes to three feature 003 endpoints. The living contract is
[../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md);
**the first implementation task copies these changes into it** (constitution III). No new
endpoints, error codes or live messages.

## Changed endpoints

| Method and path | Change | Errors (new ones in bold) | Budget |
|---|---|---|---|
| `POST /workspaces/{id}/projects/{key}/tasks` | Request gains optional `description` (Markdown, up to 50,000 characters), `priority`, `dueDate` (`YYYY-MM-DD`, or `null` for none), `assigneeIds` (up to 50) and `position` (`"top"` or `"bottom"`, default `"bottom"`). All are applied in the same write as the task; `task.created` records them (data-model.md). | `NOT_A_MEMBER` with `details: { userIds }` for assignees outside the workspace; `VALIDATION_FAILED` for bad values | 4 (unchanged) |
| `POST /workspaces/{id}/projects` | No request change. A new project is created with `showSubtasksOnBoard: true` (was `false`), returned in the response and recorded in `project.created` (data-model.md). Existing projects are unchanged; `PATCH` still sets it. | — | unchanged |
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks?cursor` | A response **without** `cursor` gains `total`: the number of live tasks in the column as the board shows it (top-level only unless the project shows subtasks on the board). Responses with a cursor leave it out. | — | 3 (unchanged) |

Notes:

- **`position: "top"`** puts the task before the column's first live task; `before`/`after`, when
  given, still win.
- **Existing callers** keep their behaviour: without the new fields, creating works as in 003, and
  `total` is an extra field older clients ignore. A client that relied on new projects hiding
  subtasks sets `showSubtasksOnBoard: false` with `PATCH`.
