# Data Model: Comments and Activity

Migration `apps/server/migrations/0004_comments.sql`, in 001's conventions:

- snake_case names;
- text IDs from `newId()`;
- epoch-millisecond timestamps;
- enums by `CHECK`.

Feature 003's tables are unchanged except for one column and one index ([../003-projects-tasks/data-model.md](../003-projects-tasks/data-model.md)).

## `comment` (new)

| Column | Type | Rules |
|---|---|---|
| `id` | text PK | |
| `workspace_id` | text not null | `references organization(id)`. Denormalised for scoping (constitution VI) |
| `project_id` | text not null | `references project(id)` |
| `task_id` | text not null | `references task(id)` |
| `author_id` | text not null | `references user(id)` |
| `body` | text, null | 1–10,000 characters after trimming (`packages/shared` `commentBodySchema`). **Null once deleted** (research R4) |
| `created_at` | integer not null | |
| `edited_at` | integer, null | Set on each edit |
| `deleted_at` | integer, null | |
| `deleted_by` | text, null | `references user(id)` |
| | | `check ((deleted_at is null) = (body is not null))`: a comment has text exactly when it isn't deleted |

Index: `comment_task_idx (task_id, created_at)`.

**States:** live (body set) → edited (body set, `edited_at` set) → deleted (body null, `deleted_at`
and `deleted_by` set). Deleted is final.

## `comment_mention` (new)

| Column | Type | Rules |
|---|---|---|
| `comment_id` | text not null | `references comment(id)` |
| `user_id` | text not null | `references user(id)` |
| `workspace_id` | text not null | Denormalised for scoping and for the later notifications feature |
| | | `primary key (comment_id, user_id)`: one row per person per comment (FR-011) |

Index: `comment_mention_user_idx (user_id, comment_id)`, for "where was I mentioned" later.

On edit, the rows are replaced by the new text's mentions. On delete, they're removed: a deleted
comment mentions nobody.

## `task.comment_count` (new column)

`integer not null default 0 check (comment_count >= 0)`. Live comments only; incremented on
create and decremented on delete in the same batch (research R5). Returned as `commentCount` in
the task shape.

## `change_event` (index and payloads)

New index: `change_event_project_idx (project_id, created_at desc, id desc)` for the project's
activity (research R9). The task timeline uses the existing
`unique (subject_type, subject_id, sequence)`.

New and extended `changes` payloads (`packages/shared` `CHANGE_ACTIONS` gains the three comment
actions):

| Action | Subject | `changes` |
|---|---|---|
| `comment.created` | the task | `{ commentId }` |
| `comment.edited` | the task | `{ commentId }` |
| `comment.deleted` | the task | `{ commentId, byAuthor: boolean }` |
| `task.moved` | the task | `{ columnId, rank, fromColumnId }`: `fromColumnId` is new in 004 |
| `task.updated` | the task | as in 003, plus `fromTitle` when the title changes |
| `task.archived` / `task.restored` | each descendant archived or restored with the root | `{ archiveRootId }`: new in 004 (research R3) |

Events never contain comment text (research R4).

## Browser state

| Key | Value | Scope |
|---|---|---|
| `ppm.timeline.filter` | `"all"` or `"comments"` | This browser; shared by task timelines and project activity (FR-015) |

## Shared constants (`packages/shared`)

- `MAX_COMMENT_LENGTH = 10_000`;
- `commentBodySchema`;
- `MENTION_PATTERN`, the regular expression for `@[label](mention:id)`, with `parseMentions(text)`
  returning unique user IDs;
- `TIMELINE_PAGE_SIZE = 50`.

A test checks the three new actions against the shared list.
