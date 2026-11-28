# Data Model: Notifications, Inbox and My Tasks

Migration `apps/server/migrations/0005_notifications.sql`, forward-only. Conventions as in 003:
`newId()` text IDs, epoch-millisecond integers, every tenant row carries `workspace_id`
(constitution VI). Types are regenerated with `pnpm db:types`.

## New tables

### `task_follow`

| Column | Type | Rules |
|---|---|---|
| `task_id` | text | references `task (id)`; part of the primary key |
| `user_id` | text | references `user (id)`; part of the primary key |
| `workspace_id` | text | references `organization (id)`; equals the task's |
| `state` | text | `check (state in ('following', 'unfollowed'))` |
| `created_at`, `updated_at` | integer | |

- Primary key `(task_id, user_id)`; index `(user_id, workspace_id)` for retention cleanup.
- Auto-follow: `insert … on conflict do nothing` (an `unfollowed` row wins; research R11).
- Manual follow/unfollow: `insert … on conflict do update set state, updated_at`.

### `notification`

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key |
| `user_id` | text | the recipient; references `user (id)` |
| `workspace_id` | text | the task's workspace |
| `task_id` | text | references `task (id)` |
| `kind` | text | `check (kind in ('direct', 'update'))` |
| `first_event_at` | integer | when its first covered change happened |
| `last_event_at` | integer | when its latest covered change happened; the inbox order |
| `event_count` | integer | `check (event_count >= 1)` |
| `read_at` | integer | null while unread |
| `ever_read` | integer | `0`/`1`, default `0`; set to `1` with the first read and never cleared |
| `created_at` | integer | when it was created; compared with membership (research R6) |

Indexes:

- `(user_id, last_event_at desc, id desc)`: inbox pages;
- `(user_id) where read_at is null`: unread count and unread-only pages;
- `(user_id, task_id, kind, last_event_at)`: finding the open notification to merge into (R5);
- `(last_event_at)`: retention (R10).

Merge window (FR-012): open when `ever_read = 0 and last_event_at > now − 300 000 and
first_event_at > now − 3 600 000`. Marking a notification unread again doesn't reopen it:
once read, the next event always starts a new one (spec Clarifications).

### `notification_event`

| Column | Type | Rules |
|---|---|---|
| `notification_id` | text | references `notification (id)` on delete cascade |
| `change_event_id` | text | references `change_event (id)` |
| `reason` | text | `check (reason in ('mention', 'assigned', 'unassigned', 'comment', 'status', 'priority', 'due_date', 'archived', 'restored'))` |
| `at` | integer | the change's time |

- Primary key `(notification_id, change_event_id, reason)`.
- `task.updated` changing priority and due date at once yields two rows for one event.

### `notification_setting`

| Column | Type | Rules |
|---|---|---|
| `user_id` | text | references `user (id)` |
| `type` | text | `check (type in ('comment', 'status', 'priority', 'due_date', 'archived'))` |
| `updated_at` | integer | |

- Primary key `(user_id, type)`. A row means **off**; no row means on (research R12).
- `archived` covers both archived and restored. Mentions and assignments have no type: always on.

## Changed

### `change_event`

- New column `claim_id text`: the drain that claimed the event; effects are guarded by it (research
  R2). `delivered_at` now means "processed by the in-core subscribers".
- Migration `0005` runs `update change_event set delivered_at = created_at where delivered_at is
  null` (research R3).
- New actions in `CHANGE_ACTIONS` (`packages/shared/src/projects.ts`): `task.followed`,
  `task.unfollowed`, with `changes: {}`. Excluded from the timeline's `LISTED` filter, project
  activity and the fan-out.
- Payload additions (IDs only, constitution IV "small payloads"):

| Action | New field | Meaning |
|---|---|---|
| `comment.created` | `mentionIds: string[]` | people mentioned in the comment |
| `comment.edited` | `addedMentionIds: string[]` | people mentioned now who weren't before the edit |
| `task.created` | `assigneeIds: string[]` | assignees set when creating (005 new-task dialog), when any |

Events recorded before 006 lack these fields; they're already delivered (R3), so the consumer
never reads them.

### Backfill in `0005`

- Follows for creators of open tasks: `insert or ignore into task_follow … select created_by …`.
- Follows for assignees of open tasks: same, from `task_assignee`.
- "Open" as in FR-025: not archived, project not archived, column category not done or cancelled.

## Derived, not stored

- **Unread count:** `count(*)` over `notification` where `read_at is null`, joined to `member` with
  the membership filter (R6).
- **My tasks:** a query over `task_assignee`, `task`, `workflow_column` and `project` (R13).
- **Notification sentence:** built in the web app from `notification_event.reason`, the covered
  `change_event` rows and the people and column names (R14).

## State transitions

```text
follow:        (none) ──auto──▶ following ◀──manual──▶ unfollowed
                                   (auto never changes an existing row)

notification:  open (unread, in window) ──new event, same kind──▶ open (count+1)
               open ──window passes / 1 h cap──▶ closed (unread)
               open|closed ──read──▶ read ──unread──▶ unread (closed: never merges again)
               any ──30 days after last_event_at──▶ deleted
```

## Plugin reference (constitution V)

`task.followed` and `task.unfollowed` and the three payload fields above are added to the event
catalogue documentation in this file; the generated plugin reference arrives with feature 011.
