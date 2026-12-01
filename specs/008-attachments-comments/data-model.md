# Data Model: Attachments and Rich Comments

Migration `0014_attachments.sql`. Every new table carries `workspace_id` (constitution VI).

## attachment (new)

| Column | Type | Rules |
|---|---|---|
| id | text pk | |
| workspace_id | text | → organization |
| project_id | text | → project |
| task_id | text | → task |
| comment_id | text null | → comment. Null: on the task, or a composer draft |
| kind | text | `file` or `dropbox` |
| status | text | `draft`, `pending` or `ready`. `dropbox` is always `ready` |
| name | text | 1–255 characters, the uploader's file name, with an empty name stored as `file` |
| type | text null | The uploader's type, for display only |
| preview_type | text null | `image/png`, `image/jpeg`, `image/gif` or `image/webp`, when sniffed |
| size | integer null | Bytes. Required for `file`, null for `dropbox` |
| location_id | text null | → storage_location. Null: built-in. Only for `file` |
| object_key | text null | `att/{workspace_id}/{id}`. Required for `file` |
| url | text null | Required for `dropbox`, null otherwise |
| created_by | text | → user |
| created_at | integer | |
| removed_at | integer null | |
| removed_by | text null | → user |

- Checks:
  - `kind = 'file'` ⇔ `object_key` and `size` are not null, and `url` is null;
  - `(removed_at is null) = (removed_by is null)`.
- Indexes:
  - `(task_id, created_at)` where `removed_at is null`;
  - `(comment_id)`;
  - `(status, created_at)` where `status != 'ready'`, for retention;
  - `(removed_at)` where `removed_at is not null`.
- State: `draft` → `ready` when the comment is posted. `pending` → `ready` when completed.
  `ready` → removed (`removed_at`) → purged after 35 days.

## workspace_file_usage (new)

| Column | Type | Rules |
|---|---|---|
| workspace_id | text pk | → organization |
| bytes | integer | ≥ 0. Built-in `ready` and `draft` files that aren't removed |

Updated in the same batch as every insert and removal. A purge doesn't change it: removal
already released the bytes.

## storage_location (new)

| Column | Type | Rules |
|---|---|---|
| id | text pk | |
| endpoint | text | `https://…` |
| region | text | |
| bucket | text | |
| access_key_id | text | |
| secret_key_enc | text | `like '$ba$%'` |
| created_by | text | → user |
| created_at | integer | |
| tested_at | integer | |
| last_error | text null | The bucket's last error, for Admin → Files, at most 500 characters. Cleared by a success |
| last_error_at | integer null | |
| retired_at | integer null | Set when another location becomes current |

Deployment-wide, so it has no `workspace_id`. The isolation matrix records it as admin-only.

## deployment_settings (altered)

Added columns:
- `max_file_bytes` integer, default 25,000,000 (25 MB), checked between 1 and 100,000,000;
- `workspace_quota_bytes` integer, default 5,000,000,000 (5 GB).

Sizes use decimal units, as `formatBytes` shows them.
- `storage_location_id` text null → storage_location.

## comment (altered by ALTER TABLE)

- `parent_id` text null → comment. Always a top-level comment of the same task.
- `resolved_at` integer null, `resolved_by` text null. Only on top-level comments.

## comment_reaction (new)

| Column | Type | Rules |
|---|---|---|
| comment_id | text | → comment |
| user_id | text | → user |
| emoji | text | One of `REACTIONS` (👍 👎 😄 🎉 ❤️ 👀) |
| workspace_id | text | |
| created_at | integer | |

Primary key `(comment_id, user_id, emoji)`.

## Rebuilt for CHECKs

- `notification_event.reason` adds `reply`.
- `audit_log_entry.action` adds `storage.location_changed` and `storage.limits_changed`, with
  target type `deployment`. This is migration `0015_storage_audit.sql`, written with the storage
  routes (US8), so the audit coverage test holds at every phase.

## Shared constants (`packages/shared/src/attachments.ts`)

- `REACTIONS`
- `MAX_BUILTIN_FILE_BYTES = 100 MB`
- `DEFAULT_MAX_FILE_BYTES = 25 MB`
- `DEFAULT_WORKSPACE_QUOTA_BYTES = 5 GB`
- `MAX_DIRECT_FILE_BYTES = 5 GB`
- `UPLOAD_PERMIT_SECONDS = 900`
- `ABANDONED_UPLOAD_MS = 24 h`
- `REMOVED_FILE_KEEP_MS = 35 days`
- `MAX_FILES_PER_COMMENT = 20`
- `MAX_TASK_REFS = 50`
- `PREVIEW_TYPES`
- `DROPBOX_HOSTS`
