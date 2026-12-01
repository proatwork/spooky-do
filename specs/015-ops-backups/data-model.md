# Data Model: Operations and Backups

Migration `0012_backups.sql`.

## `backup` (new, deployment-wide)

| Column | Type | Notes |
|---|---|---|
| `id` | text PK | |
| `status` | text | `running`, `complete` or `failed`. Unique partial index where `running` |
| `trigger` | text | `schedule` or `manual` |
| `started_by` | text, null | references `user`; null for the schedule |
| `started_at`, `updated_at`, `finished_at` | integer | `finished_at` is null while running |
| `step` | integer | the next piece number |
| `plan` | text, JSON | `[{ name, columns, rowid }]`, set by step 0 |
| `table_index`, `after_rowid` | integer | the data cursor |
| `pieces`, `bytes`, `rows` | integer | totals (`bytes` are compressed) |
| `row_counts` | text, JSON | `{ table: rows }` |
| `migration` | text, null | the last `d1_migrations` name |
| `error` | text, null | at most 500 characters |
| `piece_keys` | text, JSON | the pieces' R2 keys in order (migration `0013_backup_pieces.sql`) |

Indexes: `(started_at)`.

## `audit_log_entry` (rebuilt)

Adds the actions `backup.started` and `backup.downloaded`, and the target type `backup`.
