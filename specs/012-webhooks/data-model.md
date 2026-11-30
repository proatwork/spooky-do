# Data Model: Outbound Webhooks

Migration `apps/server/migrations/0010_webhooks.sql`, forward-only. Regenerate the types with
`pnpm db:types`.

## Changed tables

### `plugin_installation` (research R1, R3, R5)

| Column | Type | Rules |
|---|---|---|
| `name` | text | Null means the plugin's name. At most 60 characters |
| `events` | text | Null, or a JSON array of event names that is a non-empty subset of the manifest's events |
| `project_ids` | text | Null for the whole workspace, or a JSON array of project IDs (at least one) |
| `disabled_at` | integer | Null while active |
| `disabled_reason` | text | `check (disabled_reason in ('failures', 'creator_left', 'admin'))`. Null exactly when `disabled_at` is null |
| `consecutive_failures` | integer | not null, default 0 |

- The unique index `plugin_installation_live_idx` is dropped. A plain index on
  `(workspace_id, plugin_id) where uninstalled_at is null` replaces it.
- The install batch enforces "once" and "at most `max`" (R1).

### `plugin_delivery` (rebuilt; R4, R9)

Same columns as 011, with these changes:

| Column | Change |
|---|---|
| `change_event_id` | Now nullable. Null for test deliveries |
| `test` | New. `integer not null default 0 check (test in (0, 1))` |
| `max_attempts` | New. `integer not null default 5 check (max_attempts between 1 and 8)` |

- Indexes and `unique (installation_id, idempotency_key)` are kept. Test keys are
  `test:<uuid>`.
- Every row is copied with `test = 0` and `max_attempts = 5`.

### `audit_log_entry` (rebuilt)

Adds the actions `plugin.disabled`, `plugin.enabled` and `plugin.secret_regenerated`. Every row
is copied. The audit completeness test lists the new actions.

- Auto-disable is audited as `plugin.disabled` with no actor, `{ reason }`.
- Disabling because the creator left is audited the same way, with `{ reason: "creator_left" }`,
  in the member removal batch.

## Recorded changes

- `task.created` changes gain `depth`, the new task's depth (R13).

## Shared constants

| Name | Value |
|---|---|
| `PLUGIN_RETRY_POLICIES` | `standard`: 60, 300, 900, 2400 s (5 attempts). `extended`: also 7200, 21600, 54000 s (8 attempts) |
| `PLUGIN_MAX_ATTEMPTS` | Removed. Rows carry `max_attempts` |
| `PLUGIN_AUTO_DISABLE_AFTER` | 5 deliveries in a row ending failed |
| `PLUGIN_INSTANCES_MAX` | 50, the most a manifest may ask for |
| `INSTALLATION_NAME_MAX_LENGTH` | 60 |
| `GENERATED_SECRET_BYTES` / prefix | 32 / `whsec_` |
| `WEBHOOK_COMMENT_MAX_CHARS` | 2,000 (plugin) |
| `WEBHOOK_TIMEOUT_MS` | 10,000 (plugin) |
| `WEBHOOK_SIGNATURE_TOLERANCE_S` | 300 (docs) |

## States

```text
installation:  active ──(5 failed in a row | creator left | admin)──▶ disabled ──(admin enables)──▶ active
                  └──────────────────────────(uninstall)──────────────────────────▶ uninstalled
delivery:      pending ──2xx──▶ delivered ──redeliver──▶ pending
                  │ └─fail, attempts < max──▶ pending (next delay)
                  └─fail, attempts = max | disabled | uninstalled──▶ failed ──redeliver──▶ pending
```
