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
- **Losing access:** when `/ws/user` delivers `ACCESS_REVOKED` for the workspace, the client
  closes its project sockets. Every API request checks access again (constitution VI).

### Project hub messages

`{ "type", "at", "projectId", ...payload }`. Never sent to the session that made the change
(FR-032). Messages carry IDs and changed values only; wording comes from the client's catalogue.

| type | Payload | What the client does |
|---|---|---|
| `TASK_CREATED` | `{ task }` (page shape) | Inserts it in its column and under its parent if those are loaded; updates the parent's progress |
| `TASK_UPDATED` | `{ ref, changes }` (`title`, `priority`, `dueDate`, `assignees`, `descriptionChanged`) | Patches the cached task; refetches it if the description changed and it's open |
| `TASK_MOVED` | `{ ref, columnId, statusCategory, rank }` | Moves the card; updates ancestors' progress if the category changed |
| `TASK_REPARENTED` | `{ ref, parentRef, ancestors, depth }` | Moves the row in the list tree; refetches affected parents' progress |
| `TASK_ARCHIVED` | `{ refs, rootRef, byName }` | Removes them from the board and list; an open task among them shows "{person} archived this task." and becomes read-only |
| `TASK_RESTORED` | `{ refs, rootRef }` | Refetches the pages they belong to |
| `PROJECT_UPDATED` | `{ changes }` | Patches name, description or the board setting |
| `PROJECT_ARCHIVED` / `PROJECT_RESTORED` | `{ byName? }` | Switches the project to read-only (or back) and shows the archived banner |

### Project hub server-side API

```text
ProjectHub.publish(message: ProjectLiveMessage, opts: { excludeSessionId: string }): Promise<{ delivered: number }>
```

Called in `waitUntil` after the D1 batch has committed. Target: on other screens within 5 seconds
(FR-032), verified by a two-context Playwright test.
