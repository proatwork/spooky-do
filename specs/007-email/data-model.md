# Data Model: Email Digests

Migration `apps/server/migrations/0006_email.sql`, forward-only. Conventions as in 001 and 006:
`newId()` text IDs, epoch-millisecond integers, secrets as `$ba$` payloads (001 research R12).
Types are regenerated with `pnpm db:types`.

## New tables

### `email_setup` (single row, deployment-wide)

| Column | Type | Rules |
|---|---|---|
| `id` | integer | primary key, `check (id = 1)` |
| `provider` | text | `check (provider in ('resend', 'postmark'))` |
| `api_key_enc` | text | `check (api_key_enc like '$ba$%')`; never returned (FR-002) |
| `from_name` | text | 1–100 characters |
| `from_address` | text | an email address, lower-cased, at most 254 characters |
| `message_stream` | text | Postmark only: the stream to send on, default `outbound`, at most 50 characters; null for Resend |
| `app_url` | text | `https://` origin (or `http://localhost…` for development), no path, at most 200 characters |
| `enabled` | integer | `0`/`1`, default `0` |
| `credentials_updated_at` | integer | set when `provider`, `api_key_enc` or `from_address` changes |
| `last_test_at`, `last_test_ok`, `last_test_message` | integer, integer, text | the latest test email's result |
| `last_run_at` | integer | when the digest scan last ran (FR-033) |
| `updated_at` | integer | |
| `updated_by` | text | references `user (id)` |

- The row exists only once an admin saves the form; no row means "not set up".
- `check (enabled = 0 or coalesce(last_test_ok = 1 and last_test_at >= credentials_updated_at, 0))`
  (FR-004), the same rule as 001's `sign_in_provider`. `app_url` is `not null`, so a row can't
  exist without it.

### `notification_email_setting`

One row per type a person turned **off** for email (absence means on, FR-011), as 006's
`notification_setting` does for the app.

| Column | Type | Rules |
|---|---|---|
| `user_id` | text | references `user (id)`; part of the primary key |
| `type` | text | `check (type in ('mention', 'assignment', 'comment', 'status', 'priority', 'due_date', 'archived'))`; part of the primary key |
| `updated_at` | integer | |

`assignment` covers `assigned` and `unassigned`; `archived` covers `archived` and `restored`, as in
006. The CHECK list equals `EMAIL_SETTING_TYPES` in `packages/shared/src/email.ts` (asserted by a
schema test, as 002 does for appearance).

### `email_delivery` (the delivery log)

| Column | Type | Rules |
|---|---|---|
| `id` | text | primary key; also the provider idempotency key (research R6) |
| `user_id` | text | references `user (id)`; null for nobody (never: tests are sent to the admin) |
| `recipient` | text | the address used, at the time it was used |
| `kind` | text | `check (kind in ('digest', 'test'))` |
| `period_key` | text | digests: `daily:2026-11-30` or `weekly:2026-11-30` (the local date of the due 08:00); null for tests |
| `period_start`, `period_end` | integer | the digest's period (research R4); null for tests |
| `status` | text | `check (status in ('pending', 'sent', 'failed'))` |
| `attempts` | integer | `check (attempts >= 0)`, default `0` |
| `provider` | text | `resend` or `postmark`, at the time of sending |
| `provider_message_id` | text | null until sent |
| `error` | text | the provider's reason, at most 500 characters; null unless failed or retrying |
| `entry_count` | integer | entries listed (digests) |
| `created_at`, `updated_at` | integer | |

- Unique `(user_id, period_key)` where `kind = 'digest'`: at most one digest per person per period
  (FR-022).
- Index `(created_at desc, id desc)`: log pages; `(status, created_at desc, id desc)`: the
  "Failed" filter; `(created_at)` serves retention (FR-032).
- Pending rows whose send was dropped (email turned off, empty digest) are **deleted**, not kept
  (spec Edge Cases).

## Changed tables

### `user` ([BA+] columns, camelCase as in 001 and 002)

| Column | Type | Rules |
|---|---|---|
| `digestFrequency` | text | `check ("digestFrequency" in ('off', 'daily', 'weekly'))`, default `'daily'` (FR-009) |
| `timeZone` | text | IANA name, at most 64 characters; null until the browser reports one (FR-010) |
| `digestDueAt` | integer | the next scheduled 08:00 as epoch ms; null means "compute at the next scan" (research R3) |

Partial index `("digestDueAt") where "digestFrequency" <> 'off'` for the scan.

Changing `digestFrequency` or `timeZone` recomputes `digestDueAt` in the same write
(research R3), so no digest is skipped or doubled.

### `audit_log_entry`

Rebuilt (SQLite can't alter a CHECK) with the same columns and indexes, adding:

- actions `email.setup_changed`, `email.tested`, `email.enabled`, `email.disabled`;
- target type `email`.

The rebuild copies every row in the same migration; a test asserts row counts and the new
values.

## State and rules

- **Digest period** (research R4): `period_end` = the due time; `period_start` = `period_end −
  24 h` (daily) or `− 7 days` (weekly). The period uses the scheduled time, so a late send doesn't
  shift it.
- **Digest contents** (FR-015): `notification` rows of the person with `read_at is null`,
  `last_event_at` in `[period_start, period_end)`, passing 006's membership filter (`visible`),
  and with at least one covered event whose type the person has on for email.
- **Retention** (FR-032): the daily cleanup deletes `email_delivery` rows with `created_at <
  now − 30 days`, in chunks, with 006's notifications.
- **Unsubscribe** sets `digestFrequency = 'off'` and `digestDueAt = null` (FR-024).

## Shared constants (`packages/shared/src/email.ts`)

`EMAIL_PROVIDERS`, `DIGEST_FREQUENCIES`, `EMAIL_SETTING_TYPES`, `DIGEST_HOUR = 8`,
`DIGEST_WEEKDAY = 1` (Monday), `DIGEST_MAX_ENTRIES = 50`, `DIGEST_LAG_MS = 15 min`,
`EMAIL_MAX_ATTEMPTS = 5`, `EMAIL_RETRY_DELAYS_S = [60, 300, 900, 2400]`,
`DELIVERY_RETENTION_MS = 30 days`, `DELIVERY_PAGE_SIZE = 50`.
