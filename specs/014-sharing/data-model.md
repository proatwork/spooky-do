# Data Model: Sharing

Migration `0011_sharing.sql`.

## `project` (changed)

| Column | Type | Notes |
|---|---|---|
| `public_token_hash` | text, null | Hex SHA-256 of the token. Unique where not null (`project_public_token_idx`) |
| `public_token_enc` | text, null | The token, encrypted with the secrets port (`$ba$…`) |
| `public_enabled_by` | text, null | References `user.id`. Who turned the link on or last replaced it |
| `public_enabled_at` | integer, null | When |

Check: all four are null together, or none is.

SQLite can't add a table CHECK with `alter table`. The rule is kept by the single repository
function that writes these columns, and a test covers it.

## `audit_log_entry` (rebuilt)

Rebuilt as in 0010, adding:

- actions `project.public_link_enabled`, `project.public_link_disabled` and
  `project.public_link_replaced`;
- target type `project`, with a snapshot of `{ name, key }`.

The `.kysely-codegenrc.json` overrides and `AUDIT_ACTIONS` gain the same values.

## State

```text
off ──turn on──▶ on ──replace──▶ on (new token)
 ▲                │
 └────turn off────┘
```

The link only works when it's on, the project isn't archived and the workspace isn't archived.
