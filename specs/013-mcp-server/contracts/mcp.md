# MCP surface: feature 013

One Worker route, streamable HTTP, stateless. Spec versions 2025-11-25 (`initialize`) and
2026-07-28 (`server/discover`) are both answered (research R2).

## Endpoints

| Method and path | What | Auth |
|---|---|---|
| `POST /mcp` | The only place an MCP token is accepted. JSON-RPC: `initialize` / `server/discover`, `tools/list`, `tools/call`, `ping` | Bearer access token, `aud` = `{origin}/mcp` |
| `GET /mcp`, `DELETE /mcp` | 405 (no streams, no sessions) | – |
| `GET /.well-known/oauth-protected-resource`, `…/oauth-protected-resource/mcp` | RFC 9728 metadata: `resource`, `authorization_servers: ["{origin}/api/auth"]`, `scopes_supported: ["ppm"]` | none, CORS `*` |
| `GET /.well-known/oauth-authorization-server/api/auth` | RFC 8414 metadata from the provider: PKCE `S256`, `registration_endpoint`, `authorization_endpoint`, `token_endpoint` (form-urlencoded) | none, CORS `*` |
| `/api/auth/oauth2/*`, `/api/auth/jwks` | The provider's endpoints (authorize, token, register, revoke, consent) | per OAuth 2.1 |

No token, a bad or expired token, a wrong `aud`, a deleted consent or a deactivated person →
401 with `WWW-Authenticate: Bearer resource_metadata="{origin}/.well-known/oauth-protected-resource/mcp"`.

## Instructions

`InitializeResult.instructions` (and `DiscoverResult.instructions`) is the fixed text in the
spec's Communication table.

## Tools

Generated (`tools.gen.ts`) from every route `MCP_ROUTES` opens, with the name the map gives it.
Every tool that acts in a workspace takes `workspaceId`. Coverage (US2
scenario 1, FR-006):

| Area | Read | Write |
|---|---|---|
| Workspaces | `list_workspaces`, `get_workspace`, `list_members` | – |
| Projects | `list_projects`, `get_project`, `get_project_activity` | – |
| Tasks | `get_task` (with ancestors and subtasks), `list_project_tasks`, `list_column_tasks`, `list_my_tasks`, `resolve_task_refs`, `list_archived_tasks` | `create_task`, `update_task`, `move_task`, `reparent_task`, `restore_task`, `set_assignees`, `follow_task`, `unfollow_task` |
| Comments | `list_task_comments` | `create_comment` (a reply with `parentId`), `update_comment`, `add_reaction`, `remove_reaction`, `resolve_comment`, `reopen_comment` |
| Labels | `list_labels` | `add_label_to_task`, `remove_label_from_task` |
| Files | `list_task_files` (name, size, type) | – |
| Search | `search` (filter syntax: `assignee:`, `status:`, `is:`, `label:`, `priority:`, `due:` …) | – |
| Notifications | `list_notifications`, `count_unread_notifications` | `mark_notification_read`, `mark_notification_unread`, `mark_all_notifications_read` |

37 tools, the names in `apps/server/src/mcp/access.ts`; `pnpm mcp:check` pins the generated
file. An unknown tool name is a JSON-RPC error (`-32602`), not a tool result. Closed routes are
listed in research R4; `requireSession` refuses them for an MCP principal with
`MCP_NOT_AVAILABLE`.

### Annotations

| Route kind | `readOnlyHint` | `destructiveHint` | `idempotentHint` |
|---|---|---|---|
| GET | true | false | true |
| PUT, DELETE (only removes a mark: a reaction, a label, a follow) | false | false | true |
| POST, PATCH | false | false | false |

### Results and errors

- Success: `structuredContent` is the API's JSON body, and one text block holds the same JSON.
  Lists carry `nextCursor`; the description says to pass it back as `cursor`.
- API error: `isError: true`, `structuredContent: { code, message }`, and the text block is the
  message (FR-009).

## Query budget

| Call | Queries |
|---|---|
| Token check, on every call | 1 (JWKS cached per isolate) |
| `initialize` / `server/discover`, `tools/list` | token check only |
| `tools/call` | token check + the wrapped API route's budget |
