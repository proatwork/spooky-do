# Live channel: feature 006

Copied into [../../001-setup-signin-workspaces/contracts/live-channel.md](../../001-setup-signin-workspaces/contracts/live-channel.md)
by the first implementation task. These are **per-person** messages on `/ws/user` (the
`UserChannel` Durable Object), next to 001's access messages. Messages carry counts and IDs only.

| Type | Payload | Sent by | When | Client reaction |
|---|---|---|---|---|
| `NOTIFICATIONS_CHANGED` | `{ unreadCount }` | the outbox consumer | after a batch that created or extended a notification for this person commits | set the bell count; invalidate the inbox query |
| `NOTIFICATIONS_CHANGED` | `{ unreadCount }` | read, unread and read-all endpoints | after the write commits, to every socket of the caller, the acting tab included (tabs of one browser share a session; the count is absolute) | as above |
| `MY_TASKS_CHANGED` | `{ workspaceId }` | the outbox consumer | a task's status, assignees, priority, due date or archive state changed; sent to current and removed assignees, the actor included | invalidate My tasks for that workspace |

- **Reconnecting:** as in 001, the client refetches the unread count (and an open inbox or My tasks)
  after every reconnect, so a missed message costs at most one reconnect's delay.
- **Delivery is best-effort:** the consumer pushes after its batch commits; a failed push is logged,
  never retried, and never fails the drain.
