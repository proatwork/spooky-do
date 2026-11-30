# HTTP API: feature 010

Copied into the living contract ([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "Search (feature 010)" by the first implementation task (constitution III).

## Shapes

- **Segment:** `{ text, match }`. A piece of a title or excerpt; `match` marks matched words.
- **SearchResult:**
  - `{ task: { id, ref, title, columnId, statusCategory, priority, dueDate, archivedAt },
    workspace: { id, name }, project: { key, name }, column: { name }, ancestors: [{ ref, title
    }], title: [Segment], excerpt: [Segment] | null, comment: { id, excerpt: [Segment] } | null }`
  - `ancestors` runs from the top-level task down.
- **Problem:** `{ code, raw, value? }`.
  - `code` is one of `unknown_filter`, `unknown_label`, `unknown_person`, `unknown_column`,
    `bad_priority`, `bad_date`, `bad_state`, `unknown_task`, or `too_many_words`.
  - `raw` is the part of the query concerned.
  - The web words each code with the spec's Communication table.
- **SearchPage:**
  - `{ items: [SearchResult], nextCursor, total, problems: [Problem], jump: { ref, workspaceId }
    | null, ancestors?: { [taskId]: { ref, title, depth, parentId } } }`
  - `total` counts at most 1,000.
  - `ancestors` is present only with `project`.

## Endpoints

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /search?q&workspace&project&comments&cursor&tz` | signed in | `q` (up to 500 characters); `workspace` (one workspace; required with `project`); `project` (a key); `comments` (`1` to include comments); `tz` (an IANA zone, used when the profile has none) | `SearchPage` | `VALIDATION_FAILED` (query too long), `NOT_FOUND` (workspace or project not visible) | 4 |
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks?q&tz` (003, extended) | viewer | New `q`: the column page shows only matching tasks, in board order; the first page's `total` counts matches | `Page<Task>` + `problems` when `q` is given | as 003 | 4 (3 without `q`) |

- Without `workspace`, the search covers the workspaces the person is a member of.
- `jump` is set when the query is only a task reference that resolves within the scope.
- Results respect access exactly as task reads do. Archived tasks appear only with `is:archived`.
