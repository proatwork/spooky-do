# HTTP API: feature 004

The living API contract is [../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md)
(constitution III). **The first implementation task copies the sections below into it**, so
`test/budgets/coverage.test.ts` asks for a budget test for each new endpoint before it's built.
Base path, authentication, CSRF and the error shape are as in 001.

## New error codes

| Code | HTTP | When |
|---|---|---|
| `TASK_ARCHIVED` | 409 | A comment write on an archived task (archived alone or with an ancestor) |
| `COMMENT_DELETED` | 409 | Editing or deleting a comment that was already deleted |

Also used:

- `FORBIDDEN`: Viewers, or editing or deleting someone else's comment without the right;
- `PROJECT_ARCHIVED`, `WORKSPACE_ARCHIVED`;
- `NOT_A_MEMBER`, with `details: { userIds }`, for mentions;
- `VALIDATION_FAILED`, with `details: { reason: "empty" | "tooLong", count }`;
- `NOT_FOUND`: the task or comment isn't in this workspace.

## Shapes

**Comment:** `{ id, taskId, authorId, body, createdAt, editedAt, deletedAt, deletedBy, mentions:
[userId] }`. `body` is `null` and `mentions` is `[]` once deleted.

**Person:** `{ id, name, image, inWorkspace }`.

**TimelineEntry:** `{ id, sequence, at, kind: "comment" | "change", action, actorId, via, changes,
comment? }`.

- `comment` is set on `comment.created` entries.
- `changes` is the recorded payload ([../data-model.md](../data-model.md)); it never holds comment
  text.

**ActivityEntry:** `{ ...TimelineEntry, task: { id, ref, title } | null, excerpt? }`.

- `task` is `null` for project-level changes.
- `excerpt` holds the first 280 characters of a comment, mention tokens included.

**TimelinePage:** `{ items, nextCursor, people: { [userId]: Person }, tasks: { [taskId]: { ref,
title } } }`. The two maps cover every person and task the page's entries refer to.

**Task:** 003's shape gains `commentCount`.

## Endpoints

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/timeline?cursor&filter` | viewer | `filter` = `all` (default) or `comments` | `TimelinePage` of `TimelineEntry`, **newest first**, 50 per page | — | 4 |
| `GET /workspaces/{id}/projects/{key}/activity?cursor&filter` | viewer | as above | `TimelinePage` of `ActivityEntry`, newest first, 50 per page | — | 4 |
| `POST /workspaces/{id}/tasks/{ref}/comments` | member | `{ body }` | 201 `{ comment, task: { commentCount } }` | `TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `NOT_A_MEMBER`, `VALIDATION_FAILED` | 4 |
| `PATCH /workspaces/{id}/comments/{commentId}` | the author (member or admin) | `{ body }` | `{ comment }` | `FORBIDDEN`, `COMMENT_DELETED`, `TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `NOT_A_MEMBER`, `VALIDATION_FAILED` | 4 |
| `DELETE /workspaces/{id}/comments/{commentId}` | the author, or a workspace admin | — | `{ comment, task: { commentCount } }` | `FORBIDDEN`, `COMMENT_DELETED`, `TASK_ARCHIVED`, `PROJECT_ARCHIVED` | 4 |

Notes:

- **Timeline contents:** entries for `comment.edited` and `comment.deleted` aren't listed; the
  `comment.created` entry carries the comment's current state.
- **Project activity** also leaves out deleted comments, and descendants' own archive and restore
  entries (research R9).
- **Comment writes** insert their `change_event` in the same batch (constitution IV).
- **The author** of a comment can edit it while they can still comment in the workspace (Member or
  Admin). A deployment admin counts as an admin for deleting.
