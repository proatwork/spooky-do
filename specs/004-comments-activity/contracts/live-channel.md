# Live channel: feature 004

Adds messages to 003's project hub ([../../003-projects-tasks/contracts/live-channel.md](../../003-projects-tasks/contracts/live-channel.md)).
The connection, access checks, actor exclusion and closing rules are unchanged. **The first
implementation task copies this table into 001's living `live-channel.md`** (Project hub
messages).

| type | Payload | What the client does |
|---|---|---|
| `COMMENT_CREATED` | `{ ref, commentId }` | Refetches the task's timeline and the project's activity if loaded, and the column pages (the comment count) |
| `COMMENT_UPDATED` | `{ ref, commentId }` | Refetches the task's timeline and the project's activity if loaded |
| `COMMENT_DELETED` | `{ ref, commentId }` | Same as `COMMENT_CREATED` |

003's task messages now also refetch the named task's timeline and the project's activity.

Refetching never touches the comment composer's text (FR-024): the composer's state isn't part of
any query.
