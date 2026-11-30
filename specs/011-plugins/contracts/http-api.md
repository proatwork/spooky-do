# HTTP API: feature 011

Copied into the living contract ([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "Plugins (feature 011)", story by story (constitution III).

## Shapes

- **Plugin:** `{ id, name, version, description, events: [{ name, version }], scopes: [scope],
  settings: [Field], schedules: [cron], outboundHosts: [host], available }`. `available` is
  false when the deployment no longer binds it.
- **Field:** `{ key, label, type: "text" | "url" | "secret" | "select" | "boolean", required,
  options? }`.
- **Installation:** `{ id, pluginId, robot: { userId, name }, scopes, pendingScopes, settings,
  installedAt, installedBy, counts: { failed } }`.
  - In `settings`, secret fields read `{ set: boolean }`.
  - `pendingScopes` lists the scopes a newer manifest asks for and an admin hasn't approved yet.
- **Delivery:** `{ id, event, eventVersion, subjectId, idempotencyKey, status: "pending" |
  "delivered" | "failed", attempts, nextAttemptAt, lastStatus, lastAnswer, createdAt, updatedAt
  }`.

## Workspace admins

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/plugins` | viewer | — | `{ plugins: [Plugin], installations: [Installation] }` | — | 3 |
| `POST /workspaces/{id}/plugins/{pluginId}` | admin | `{ settings }` | 201 `{ installation }` | `ALREADY_INSTALLED`, `PLUGIN_UNAVAILABLE`, `VALIDATION_FAILED` | 4 |
| `PATCH /workspaces/{id}/plugins/{pluginId}` | admin | `{ settings?, approveScopes? }` | `{ installation }` | `VALIDATION_FAILED` | 4 |
| `DELETE /workspaces/{id}/plugins/{pluginId}` | admin | — | 204 | — | 4 |
| `GET /workspaces/{id}/plugins/{pluginId}/deliveries?status&cursor` | admin | — | `{ items: [Delivery], nextCursor }` | — | 3 |
| `POST /workspaces/{id}/plugins/{pluginId}/deliveries/{deliveryId}/replay` | admin | — | `{ delivery }` | `NOT_FAILED` | 4 |
| `POST /workspaces/{id}/plugins/{pluginId}/deliveries/replay-failed` | admin | — | `{ queued }` (at most 500) | — | 4 |

## Plugin API (bearer token)

The token is `Authorization: Bearer ppm_pl.…`. Every route in this contract is open to a plugin
token only if the scope map allows it (research R5; the reference lists the operations per scope).

| Method and path | Scope | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /plugin/storage?prefix&cursor` | `storage` | — | `{ items: [{ key, updatedAt }], nextCursor }` | — | 3 |
| `GET /plugin/storage/{key}` | `storage` | — | `{ key, value }` | `NOT_FOUND` | 3 |
| `PUT /plugin/storage/{key}` | `storage` | `{ value }` (string, at most 64 KB) | `{ key }` | `STORAGE_FULL`, `VALIDATION_FAILED` | 3 |
| `DELETE /plugin/storage/{key}` | `storage` | — | 204 | — | 3 |

## New error codes

| Code | Status |
|---|---|
| `ALREADY_INSTALLED` | 409 |
| `PLUGIN_UNAVAILABLE` | 409 |
| `NOT_FAILED` | 409 |
| `STORAGE_FULL` | 409 |
| `QUERY_BUDGET_EXCEEDED` | 429 |

## Queue

`ppm-plugins` (producer `PLUGIN_QUEUE`, DLQ `ppm-plugins-dlq`). Messages are wake-ups:
`{ kind: "deliver" }` and `{ kind: "run", runId }`.

## Plugin protocol

The core calls plugin Workers through their service binding (research R10); the reference
documents the bodies.

- `POST /events`
- `POST /scheduled`
