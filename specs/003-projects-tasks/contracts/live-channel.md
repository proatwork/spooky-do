# Live channel: feature 003 (project hub)

Amends 001's [live-channel.md](../../001-setup-signin-workspaces/contracts/live-channel.md),
which stays the one live contract. The first implementation task copies this section into it.

## Project hub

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

## Server → client messages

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

## Server-side API (Worker → Durable Object RPC)

```text
ProjectHub.publish(message: ProjectLiveMessage, opts: { excludeSessionId: string }): Promise<{ delivered: number }>
```

Called in `waitUntil` after the D1 batch has committed. Target: on other screens within 5 seconds
(FR-032), verified by a two-context Playwright test.
