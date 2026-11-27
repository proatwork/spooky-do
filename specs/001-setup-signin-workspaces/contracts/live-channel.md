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
