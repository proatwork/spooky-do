# HTTP API: feature 006

The living API contract is [../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md)
(constitution III). **The first implementation task copies the sections below into it** under a
new "Notifications and My tasks (feature 006)" heading, so `test/budgets/coverage.test.ts` asks for
a budget test for each new endpoint before it's built. Base path, authentication, CSRF and the
error shape are as in 001.

## Shapes

**NotificationReason:** `"mention" | "assigned" | "unassigned" | "comment" | "status" | "priority"
| "due_date" | "archived" | "restored"`.

**NotificationEvent:** `{ changeEventId, sequence, reason, at, action, actorId, via, changes,
commentDeleted? }`. `changes` is the recorded payload ([../data-model.md](../data-model.md));
`commentDeleted` is `true` when the event's comment has since been deleted. Comment text is never
included; the excerpt is separate.

**Notification:** `{ id, kind: "direct" | "update", readAt, firstEventAt, lastEventAt, eventCount,
actorIds, events: NotificationEvent[], moreEvents, excerpt, task: { id, ref, number, title,
archived }, project: { key, name }, workspace: { id, name } }`.

- `events` holds up to 20 covered events, oldest first; `moreEvents` counts the rest.
- `actorIds` lists everyone who acted, first actor first, without duplicates.
- `excerpt` is the first 280 characters of the newest covered comment that still exists, or `null`.

**NotificationPage:** `{ items, nextCursor, unreadCount, people: { [userId]: Person }, columns: {
[columnId]: { name } }, multipleWorkspaces }`. `Person` is 004's shape.

**NotificationSettings:** `{ comment, status, priority, due_date, archived }`, each a boolean.

**MyTask:** 003's card shape (`ref`, `number`, `title`, `columnId`, `priority`, `dueDate`,
`ancestors`) plus `project: { key, name }` and `column: { name, category }`.

**Task read:** `GET /workspaces/{id}/tasks/{ref}` returns `following: boolean` (the caller follows
the task) next to `task` and `projectArchived`. Lists and cards don't carry it.

## Endpoints

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me/notifications?cursor&unread` | signed in | `unread` = `1` for unread only | `NotificationPage`, newest first, 50 per page | — | 4 |
| `GET /me/notifications/unread-count` | signed in | — | `{ unreadCount }` | — | 3 |
| `POST /me/notifications/{id}/read` | the recipient | — | `{ notification: { id, readAt }, unreadCount }` | `NOT_FOUND` | 3 |
| `POST /me/notifications/{id}/unread` | the recipient | — | as above | `NOT_FOUND` | 3 |
| `POST /me/notifications/read-all` | signed in | — | `{ unreadCount: 0 }` | — | 3 |
| `GET /me/notification-settings` | signed in | — | `NotificationSettings` | — | 3 |
| `PUT /me/notification-settings` | signed in | `Partial<NotificationSettings>` | `NotificationSettings` | `VALIDATION_FAILED` | 3 |
| `PUT /workspaces/{id}/tasks/{ref}/follow` | viewer | — | `{ following: true }` | `NOT_FOUND` | 3 |
| `DELETE /workspaces/{id}/tasks/{ref}/follow` | viewer | — | `{ following: false }` | `NOT_FOUND` | 3 |
| `GET /workspaces/{id}/my-tasks` | viewer | — | `{ items: MyTask[] }`, ordered per FR-026 | — | 4 |

Changed:

| Method and path | Change | Budget |
|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/timeline` | New `through=<sequence>`: every entry from the newest down to that sequence, at most 500, then the usual `nextCursor` (research R7). `task.followed` and `task.unfollowed` aren't listed. | 4 (unchanged) |
| `GET /workspaces/{id}/projects/{key}/activity` | Leaves out `task.followed` and `task.unfollowed`. | 4 (unchanged) |
| `GET /workspaces/{id}/tasks/{ref}` | `following` next to `task` | unchanged |

Notes:

- **"The recipient":** a notification ID that belongs to someone else, or to a workspace the caller
  is no longer in (research R6), returns `NOT_FOUND`, never `FORBIDDEN`, so IDs can't be probed.
- **Follow** is allowed for every role that can see the task, Viewers included, and in archived
  tasks and projects (it's personal, not a change to the work). It records `task.followed` or
  `task.unfollowed` in the same batch (FR-031), only when the state actually changes.
- **Read states and settings** record no change events (FR-031).
- **Read-state writes** push `NOTIFICATIONS_CHANGED` to all the caller's open screens
  ([live-channel.md](./live-channel.md)).
- **Settings** accept only the five update types; `mention` or `assigned` in the body is
  `VALIDATION_FAILED` with `details: { reason: "alwaysOn" }`.

## Internal (not HTTP)

- **Queue `ppm-events`** (binding `EVENTS`): message `{ kind: "drain" }`. Sent after every
  committed write that recorded a change event. Consumer: the Worker's `queue()` handler.
- **Cron:** `* * * * *` re-enqueues a drain when undelivered events are older than 30 s;
  `17 3 * * *` runs retention (research R9, R10).
