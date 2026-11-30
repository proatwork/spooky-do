# Data Model: Plugins

Migration `apps/server/migrations/0009_plugins.sql`, forward-only. Types are regenerated with
`pnpm db:types`.

## New tables

### `plugin_installation`

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key |
| `workspace_id` | text | references `organization (id)` |
| `plugin_id` | text | the manifest's `id`; `unique (workspace_id, plugin_id) where uninstalled_at is null` |
| `robot_user_id` | text | references `user (id)` |
| `scopes` | text | JSON array of approved scopes |
| `scopes_version` | integer | increases when scopes are approved; tokens carry it (research R4) |
| `settings` | text | JSON; secret fields as `$ba$` payloads |
| `installed_by`, `installed_at`, `updated_at` | | |
| `uninstalled_at` | integer | null while installed |

### `plugin_delivery`

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key |
| `installation_id` | text | references `plugin_installation (id)` |
| `change_event_id` | text | references `change_event (id)` |
| `event` | text | catalog name |
| `event_version` | integer | |
| `idempotency_key` | text | `unique (installation_id, idempotency_key)` |
| `subject_id` | text | the task or project |
| `sequence` | integer | |
| `payload` | text | JSON (the event as sent), at most 64 KB |
| `status` | text | `check (status in ('pending', 'delivered', 'failed'))` |
| `attempts` | integer | default 0 |
| `next_attempt_at` | integer | |
| `last_status` | integer | the plugin's HTTP status, null on timeout |
| `last_answer` | text | first 500 characters |
| `created_at`, `updated_at` | integer | |

Indexes: `(status, next_attempt_at)` for the worker; `(installation_id, created_at)` for the log.

### `plugin_run`

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key |
| `installation_id` | text | |
| `cron` | text | |
| `minute` | integer | epoch minute; `unique (installation_id, cron, minute)` |
| `status` | text | `pending`, `done` or `failed` |
| `created_at` | integer | |

### `plugin_storage`

| Column | Type | Rules |
|---|---|---|
| `installation_id` | text | part of the primary key |
| `key` | text | 1–200 characters; part of the primary key |
| `value` | text | at most 65,536 characters |
| `updated_at` | integer | |

## Changed tables

- **`user`:** gains `robot integer not null default 0 check (robot in (0, 1))`, a better-auth
  additional field with `input: false`.
- **`audit_log_entry`:** rebuilt with `plugin.installed`, `plugin.settings_changed`,
  `plugin.scopes_approved`, `plugin.uninstalled`, `plugin.replayed`, and target type `plugin`.

## Shared constants

| Name | Value |
|---|---|
| `PLUGIN_SCOPES` | `projects:read`, `tasks:read`, `tasks:write`, `comments:read`, `comments:write`, `labels:read`, `labels:write`, `members:read`, `storage` |
| `PLUGIN_TOKEN_TTL_MS` | 15 minutes |
| `PLUGIN_RETRY_DELAYS_S` | 60, 300, 900, 2400 |
| `PLUGIN_MAX_ATTEMPTS` | 5 |
| `PLUGIN_DEFAULT_TIMEOUT_MS` / `PLUGIN_MAX_TIMEOUT_MS` | 10,000 / 30,000 |
| `PLUGIN_RATE_LIMIT_PER_MINUTE` | 60 (the rate-limit binding's limit; the same for every plugin) |
| `PLUGIN_DEFAULT_QUERY_BUDGET` / `PLUGIN_MAX_QUERY_BUDGET` | 6 / 10 |
| `PLUGIN_STORAGE_MAX_BYTES` / `PLUGIN_STORAGE_MAX_KEYS` | 1,048,576 / 1,000 |
| `PLUGIN_DELIVERY_RETENTION_MS` | 30 days |
| `PLUGIN_REPLAY_BATCH` | 500 |
| `PLUGIN_EVENT_MAX_BYTES` | 65,536 |
