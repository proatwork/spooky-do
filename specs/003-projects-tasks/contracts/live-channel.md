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
- **Losing access:** when `/ws/user` delivers `ACCESS_REVOKED` for the workspace, the client
  closes its project sockets. Every API request checks access again (constitution VI).

## Server → client messages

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

## Server-side API (Worker → Durable Object RPC)

```text
ProjectHub.publish(message: ProjectLiveMessage, opts: { excludeSessionId: string }): Promise<{ delivered: number }>
```

Called in `waitUntil` after the D1 batch has committed. Target: on other screens within 5 seconds
(FR-032), verified by a two-context Playwright test.
