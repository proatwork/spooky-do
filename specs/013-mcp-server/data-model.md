# Data Model: MCP Server

Migration `0016_mcp.sql`. It holds only the tables better-auth's OAuth provider needs; PPM adds
no table of its own (research R10).

## better-auth provider tables (generated)

`pnpm auth:generate` writes them from `oauthProvider()` and `jwt()` (research R1), and they are
copied into `0016_mcp.sql` with `[BA]` markers, as in `0001_initial.sql`:

| Table | What PPM reads it for |
|---|---|
| `oauthClient` | The client's name and redirect addresses, for the consent page and Connected apps |
| `oauthConsent` | The token check (research R3) and Connected apps; deleted on disconnect |
| `oauthAccessToken`, `oauthRefreshToken` | Deleted on disconnect (research R10) |
| `jwks` | The signing keys; read once per isolate (research R5) |
| `oauthResource`, `oauthClientResource`, `oauthClientAssertion` | Not read by PPM |

The exact columns are what the installed 1.7.26 generates; the spike (R11) confirms the names
before the migration is written. An index on `oauthConsent (userId, clientId)` serves the token
check if the generated schema lacks one.

## Connection states

| State | Meaning | Next |
|---|---|---|
| Registered | The client registered itself; no consent | Allowed → Connected |
| Connected | A consent row for the person and client | Disconnected; refresh unused for 30 days → must sign in again |
| Disconnected | Consent and tokens deleted | Allowed again → Connected |

Deactivating a person keeps the consent; the token check refuses a banned user, and reactivation
restores access. Deleting a user deletes their consents and tokens (the provider's foreign keys).

## Nothing else changes

- `change_event.via` already allows `mcp` (`0003_projects_tasks.sql`).
- No setting, no audit action, no new column.
