# HTTP API: feature 012

These additions are copied into the living contract
([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "Plugins (features 011, 012)". The 011 installation paths keyed by plugin ID are replaced
by the paths below (research R15).

## Shapes

- **Plugin** (011) gains:
  - `instances: { max, itemName } | null`;
  - `retries: "standard" | "extended"`.
- **Field** (011) gains `generated: boolean`.
- **Installation** (011) gains:
  - `name`;
  - `events: [name] | null`;
  - `projectIds: [id] | null`;
  - `status: "active" | "disabled"`;
  - `disabledReason: "failures" | "creator_left" | "admin" | null`;
  - `disabledAt`;
  - `consecutiveFailures`.

  For Members and Viewers, `url` settings read `{ set: true }`, the same way as secrets.
- **Delivery** (011) gains `test: boolean` and `maxAttempts`.

## Workspace admins

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/plugins` | viewer | — | `{ plugins, installations }` | — | 3 |
| `POST /workspaces/{id}/plugins/{pluginId}` | admin | `{ settings, name?, events?, projectIds? }` | 201 `{ installation, secrets: { key: value } }` | `ALREADY_INSTALLED`, `INSTALLATION_LIMIT`, `PLUGIN_UNAVAILABLE`, `UNSAFE_URL`, `VALIDATION_FAILED` | 5 |
| `PATCH /workspaces/{id}/installations/{installationId}` | admin | `{ settings?, name?, events?, projectIds?, approveScopes? }` | `{ installation }` | `UNSAFE_URL`, `VALIDATION_FAILED` | 5 |
| `DELETE /workspaces/{id}/installations/{installationId}` | admin | — | 204 | — | 5 |
| `POST /workspaces/{id}/installations/{installationId}/disable` | admin | — | `{ installation }` | — | 5 |
| `POST /workspaces/{id}/installations/{installationId}/enable` | admin | — | `{ installation }` | `PLUGIN_UNAVAILABLE` | 5 |
| `POST /workspaces/{id}/installations/{installationId}/settings/{key}/regenerate` | admin | — | `{ installation, secrets: { key: value } }` | `NOT_FOUND` (not a generated field) | 5 |
| `POST /workspaces/{id}/installations/{installationId}/test` | admin | `{ event }` | `{ delivery }` (after the call) | `PLUGIN_UNAVAILABLE`, `VALIDATION_FAILED` | 4 |
| `GET /workspaces/{id}/installations/{installationId}/deliveries?status&cursor` | admin | — | `{ items, nextCursor }` | — | 3 |
| `POST /workspaces/{id}/installations/{installationId}/deliveries/{deliveryId}/redeliver` | admin | — | `{ delivery }` | `NOT_FINISHED` (still pending), `PLUGIN_DISABLED` | 4 |
| `POST /workspaces/{id}/installations/{installationId}/deliveries/redeliver-failed` | admin | — | `{ queued }` (at most 500) | `PLUGIN_DISABLED` | 4 |

## Plugin API (bearer token)

| Method and path | Scope | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /plugin/events/{eventId}` | `events:read` | `{ event: { id, name }, actor, project, task, comment, summary, url }` (research R8) | `NOT_FOUND` (not an event this installation was sent) | 2 |

## New error codes

| Code | Status | Message |
|---|---|---|
| `INSTALLATION_LIMIT` | 409 | "A workspace can have up to {max} of these." Admin wording: spec Communication |
| `UNSAFE_URL` | 422 | "This address can't receive webhooks. Use a public https address." |
| `NOT_FINISHED` | 409 | "This delivery is still being sent." |
| `PLUGIN_DISABLED` | 409 | "This is turned off. Turn it on first." (redelivering to a disabled installation) |

`NOT_FAILED` (011) is replaced by `NOT_FINISHED`.

## Receivers (outbound)

`POST {url}` with `content-type: application/json`, `user-agent: PPM-Webhooks/1`, and these
headers:

| Header | Value |
|---|---|
| `PPM-Signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>` |
| `PPM-Event` | e.g. `task.status_changed` |
| `PPM-Event-Id` | The event ID, the same on every attempt |
| `PPM-Test` | `1` on test events only |

The body is the version 1 payload (`docs/plugins/schemas/webhook-payload.json`). Any 2xx means
delivered.
