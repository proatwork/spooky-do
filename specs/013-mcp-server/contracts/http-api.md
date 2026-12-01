# HTTP API: feature 013

These additions are copied into the living contract
([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "MCP (feature 013)". These routes are closed to plugin tokens and to MCP
(`PLUGIN_ROUTE_SCOPES` and `MCP_ROUTES`).

**MCP tokens and `/api/*`:** an MCP access token is valid only at `/mcp` (its audience). A
bearer on `/api/*` that isn't a plugin token answers 401 `UNAUTHENTICATED`.

### Shapes

- **McpClient:** `{ clientId, name, redirectHost, connectedAt }`. `name` is cleaned and cut to
  40 characters (research R10).

### Connected apps (the person's own)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me/mcp-clients` | Signed in | – | `{ clients: McpClient[] }` | – | 2 |
| `DELETE /me/mcp-clients/{clientId}` | Signed in, own consent | – | 204 | 404 | 2 (one batch: consent, access and refresh tokens) |

### Consent page support

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me/oauth/consent?client_id=` | Signed in | – | `{ name, redirectHost }` | 404 unknown client, 403 `NO_WORKSPACE` | 2 |

The consent page then calls the provider's consent endpoint (`/api/auth/oauth2/consent`) with
`accept`. A `before` hook on that endpoint refuses a person with no workspace (`NO_WORKSPACE`).

### Activity (unchanged)

Changes made through MCP carry `via: "mcp"`, which every activity, notification, plugin-event
and webhook shape already has.

### New error codes

| Code | HTTP | Sentence (English source) |
|---|---|---|
| `MCP_NOT_AVAILABLE` | 403 | "AI clients can't do this. Use the app." |
| `NO_WORKSPACE` | 403 | "You aren't a member of any workspace yet, so an AI client would have nothing to work with." |
