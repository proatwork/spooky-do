# Live Channel Contract: Feature 001

This is the per-user WebSocket channel that makes lost access take effect on open screens
(FR-014, SC-003; research R10).

## Connecting

- **URL:** `GET /ws/user` with `Upgrade: websocket`.
- **Checks in the Worker before the request reaches the Durable Object:**
  - a valid session cookie
  - `Origin` equal to the deployment's own origin

  If either check fails, the server responds 401 or 403 and no Durable Object is created.
- **Routing:** the request is forwarded to `UserChannel` for that user, via
  `getByName(userId)`. The socket's attachment holds `{ sessionId }`, and the socket is tagged
  `session:{sessionId}` so that a single session can be targeted.
- **Heartbeat:** the client sends `"ping"` every 30 seconds, and the Durable Object answers `"pong"`
  automatically (`setWebSocketAutoResponse`), without waking up.
- **Reconnecting:** the client reconnects with exponential backoff (1 s, doubling, capped at
  30 s). **After every reconnect it calls `GET /api/me`**, so a message missed while disconnected
  can't leave stale access in place.

## Server → client messages

Every message is JSON `{ "type": ..., "at": <epoch ms>, "bySelf"?: true, ...payload }`. `bySelf` marks a change the person made themselves (leaving a workspace, changing their own role). It is never sent to the session that made the change, and the client clears or refetches data **without showing a notice** (constitution X and XIII). Messages carry only IDs and
codes. The client looks up the wording in its translation catalog (constitution XIII).

| type | Payload | Sent when | What the client does |
|---|---|---|---|
| `ACCESS_REVOKED` | `{ workspaceId, workspaceName, byAdminName }` | The person was removed from a workspace | Wipes that workspace's cached data. If the person is looking at it, shows the removal notice ("You no longer have access to {workspace}…") and goes to another workspace. |
| `ROLE_CHANGED` | `{ workspaceId, role }` | An admin changed the person's role | Refetches permissions and shows "Your role in {workspace} is now {role}." |
| `WORKSPACE_ARCHIVED` | `{ workspaceId }` | The workspace was archived | Switches that workspace to read-only and shows a notice |
| `SESSIONS_ENDED` | `{ sessionIds: [...] \| "all" }` | An admin ended sessions, or the person reset their password | If this session is listed: clears its cached data and goes to sign-in |
| `ACCOUNT_DEACTIVATED` | `{}` | An admin deactivated the person | Clears all cached data and goes to sign-in, which shows the deactivated notice |

## Server-side API (Worker → Durable Object RPC)

```text
UserChannel.notify(message: LiveMessage, opts?: { excludeSessionId?: string }): Promise<{ delivered: number }>
UserChannel.closeSessions(sessionIds: string[] | "all"): Promise<void>
```

- A push is sent **after** the D1 change has committed.
- Access checks never rely on the push. Every API request checks again (constitution VI).
- **Timing target:** at most 5 seconds from the admin action to the notice on screen (SC-003),
  verified by a Playwright test.

## Project hub (feature 003)

- **URL:** `GET /ws/project/{workspaceId}/{projectId}` with `Upgrade: websocket`, opened while a
  board, list or task of that project is on screen, and closed when the person leaves the project.
- **Checks in the Worker before the Durable Object:** a valid session, the same-origin check, and
  workspace access at Viewer or above, with the project in that workspace. Otherwise 401, 403 or
  404, and no Durable Object is created.
- **Routing:** `ProjectHub` per project, `getByName(projectId)`. Sockets are tagged
  `session:{sessionId}` like `UserChannel`'s.
- **Heartbeat and reconnecting:** as `/ws/user`. **After every reconnect the client refetches the
  project's open pages and task**, so a message missed while disconnected can't leave the board
  stale.
- **Losing access:** the person's `UserChannel` records each project hub they join (in its own
  storage, not D1). When their sessions end (sign-out elsewhere, deactivation, password change),
  their hub sockets close with `4001` and stay closed. When they leave or are removed from the
  workspace, their sockets in its projects close with `4002`: the client reconnects and the
  upgrade checks access again, so a deployment admin keeps access (FR-016a) and anyone else is
  refused. The client also leaves the workspace on `ACCESS_REVOKED`, and every API request checks
  access again (constitution VI).

### Project hub messages

`{ "type", "at", "projectId", "projectKey", ...payload }`. Never sent to the session that made the
change (FR-032). Messages name what changed and the client refetches it, so a client can never
apply a stale patch; wording comes from the client's catalogue.

| type | Payload | What the client does |
|---|---|---|
| `TASK_CREATED` | `{ ref }` | Refetches the project's loaded columns, list pages and open tasks |
| `TASK_UPDATED` | `{ ref }` | Same refetch (title, description, priority, due date or assignees changed) |
| `TASK_MOVED` | `{ ref }` | Same refetch; ancestors' progress comes back with it |
| `TASK_REPARENTED` | `{ ref }` | Same refetch |
| `TASK_ARCHIVED` | `{ ref, byName }`, `ref` being the archived (root) task | Same refetch; an open task that is `ref` or below it shows "{person} archived this task." and becomes read-only |
| `TASK_RESTORED` | `{ ref }` | Same refetch; clears the notice |
| `PROJECT_UPDATED` | — | Refetches the project |
| `PROJECT_ARCHIVED` / `PROJECT_RESTORED` | `{ byName }` on archive | Refetches the project, which switches it to read-only (or back) with the archived banner |
| `COMMENT_CREATED` | `{ ref, commentId }` (feature 004) | Refetches the task's timeline and the project's activity if loaded, and the column pages (the comment count) |
| `COMMENT_UPDATED` | `{ ref, commentId }` (feature 004) | Refetches the task's timeline and the project's activity if loaded |
| `COMMENT_DELETED` | `{ ref, commentId }` (feature 004) | Same as `COMMENT_CREATED` |
| `WORKFLOW_CHANGED` | — (feature 009) | Refetches the project (its columns and moving columns) and its loaded column pages. Sent when the project's template or own columns change, when a re-map of the project finishes, and when its workflow is switched, detached or linked. Template changes reach linked projects through the `ppm-workflow` announce job. |

From feature 004, the task messages above also refetch the named task's timeline and the
project's activity. Refetching never touches the comment composer's text.

### Project hub server-side API

```text
ProjectHub.publish(message: ProjectLiveMessage, opts: { excludeSessionId: string }): Promise<{ delivered: number }>
```

Called in `waitUntil` after the D1 batch has committed. Target: on other screens within 5 seconds
(FR-032), verified by a two-context Playwright test.

## Notification messages (feature 006)

Per-person messages on `/ws/user`, added by feature 006 ([../../006-notifications/contracts/live-channel.md](../../006-notifications/contracts/live-channel.md)).

| Type | Payload | Sent by | When | Client reaction |
|---|---|---|---|---|
| `NOTIFICATIONS_CHANGED` | `{ unreadCount }` | the outbox consumer | after a batch that created or extended a notification for this person commits | set the bell count; invalidate the inbox query |
| `NOTIFICATIONS_CHANGED` | `{ unreadCount }` | read, unread and read-all endpoints | after the write commits, to every socket of the caller, the acting tab included (tabs of one browser share a session; the count is absolute) | as above |
| `MY_TASKS_CHANGED` | `{ workspaceId }` | the outbox consumer | a task's status, assignees, priority, due date or archive state changed; sent to current and removed assignees, the actor included | invalidate My tasks for that workspace |

- **Reconnecting:** as in 001, the client refetches the unread count (and an open inbox or My tasks)
  after every reconnect, so a missed message costs at most one reconnect's delay.
- **Delivery is best-effort:** the consumer pushes after its batch commits; a failed push is logged,
  never retried, and never fails the drain.
