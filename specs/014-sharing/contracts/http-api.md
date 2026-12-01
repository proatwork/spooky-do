# HTTP API: feature 014

These additions are copied into the living contract
([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "Sharing (feature 014)".

### Shapes

- **Project** (003, extended): gains `publicLink: boolean`, true while the project's public link
  is on.
- **PublicLink:** `{ enabled, url: string | null, enabledAt: number | null }`. `url` is the full
  `/share/{token}` address while it's on.
- **PublicProject:** `{ key, name, description }`.
- **PublicColumn:** `{ id, name, category, color, icon, taskCount }`, counting live top-level
  tasks.
- **PublicTask:** `{ ref, number, title, columnId, statusCategory, priority, dueDate, progress: {
  done, total }, labels: [{ name, color }] }`.
- **PublicTaskDetail:** `PublicTask` plus `{ description, parent: { ref, title } | null,
  subtasks: [PublicTask], moreSubtasks }`. Mentions in `description` read `@…`.

No public shape carries a user ID, name, email, picture, comment or activity.

### Project public link (members and admins)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/projects/{key}/public-link` | viewer | — | `PublicLink` | `NOT_FOUND` | 3 |
| `PUT /workspaces/{id}/projects/{key}/public-link` | admin | — | `PublicLink` (the same link when it's already on) | `PROJECT_ARCHIVED` | 4 |
| `DELETE /workspaces/{id}/projects/{key}/public-link` | admin | — | `PublicLink` (`enabled: false`) | — | 4 |
| `POST /workspaces/{id}/projects/{key}/public-link/replace` | admin | — | `PublicLink` with a new `url` | `NOT_FOUND` (link is off), `PROJECT_ARCHIVED` | 4 |

### Public (no session)

Every answer carries `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and
`Referrer-Policy: no-referrer`, and is rate limited per IP (`SHARE_RATE_LIMITER`, 120 a minute).
A token that is unknown, off, replaced, or whose project or workspace is archived gets `NOT_FOUND`.

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /share/{token}` | — | `{ appName, project: PublicProject, columns: [PublicColumn] }` | `NOT_FOUND` | 1 |
| `GET /share/{token}/columns/{columnId}/tasks?cursor` | — | `{ items: [PublicTask], nextCursor, total? }` (`total` on the first page) | `NOT_FOUND` | 1 |
| `GET /share/{token}/tasks/{ref}` | — | `{ task: PublicTaskDetail }` | `NOT_FOUND` (`details.reason`: `task` when only the task is missing) | 1 |

