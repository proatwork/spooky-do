# Quickstart: MCP Server

Run the app locally (`pnpm db:migrate:local`, then `pnpm dev`, see MANUAL.md). Claude Code can
reach `http://localhost:{port}/mcp` directly. Claude.ai or ChatGPT need the local Worker behind a
tunnel (for example `cloudflared tunnel --url http://localhost:{port}`).

The owner asked for this manual run with Claude Code before 013 is called Done (spec
Clarifications); its result goes in the report.

## Connect (US1)

1. `claude mcp add --transport http ppm http://localhost:{port}/mcp`, then `/mcp` → ppm →
   Authenticate. The browser opens PPM's sign-in.
2. Sign in as a Member. The consent page names the client and "It will return to {host}."
   Choose "Allow".
3. In the client, list the tools: no admin, archive, delete or file-removal tools
   ([contracts/mcp.md](./contracts/mcp.md)).
4. Profile → Connected apps: the client shows "Connected {date}".

## Work through the client (US2)

5. Ask "what's on my plate?": the client calls `list_my_tasks`.
6. Ask it to move a task and comment on it. The task's activity reads "… · via MCP".
7. Ask it to archive the task: it has no tool for it. `POST …/archive` with the same token by
   hand (curl) answers 401: MCP tokens work only at `/mcp`.
8. Profile → Connected apps → "Disconnect": the client's next call gets 401 and it asks you to
   sign in again.

## Automated

- `pnpm --filter @ppm/server test`: OAuth flow (register, authorize, consent, token, refresh,
  revoke), the MCP principal, route map completeness, closed-route refusals, deployment admin as
  member, attribution, isolation across workspaces and roles, query budgets, the migration.
- `pnpm --filter @ppm/server mcp:check`: the generated tools match the OpenAPI document and
  every open route has a tool (SC-005).
- `pnpm --filter @ppm/web test`: consent page and Connected apps.
- `pnpm openapi:check`, `pnpm i18n:check`, `pnpm typecheck`, `pnpm check`.
